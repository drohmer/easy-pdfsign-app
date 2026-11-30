import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useHistory } from './utils/useHistory'
import { withNumber } from './utils/numbering'
import { PDFDropZone } from './components/PDFDropZone'
import { PDFViewer } from './components/PDFViewer'
import { SignaturePanel } from './components/SignaturePanel'
import { ExportButton } from './components/ExportButton'
import { useLanguage } from './i18n'
import { analyzePdfForSignature, fitInFrame, type SignaturePlacement } from './utils/pdfAnalysis'
import { safeGet, safeSet } from './utils/storage'
import { DEFAULT_HIGHLIGHT_COLOR, DEFAULT_TEXT_COLOR, type RectTool } from './utils/constants'
import { isTypingInField } from './utils/keyboard'
import { moveToStackIndex, reorderElement, type LayerMove } from './utils/layers'

export interface SignatureElement {
  id: string
  type: 'signature' | 'drawing' | 'name' | 'date' | 'location' | 'text' | 'check' | 'cross' | 'rect'
  x: number
  y: number
  width: number
  height: number
  content: string
  page: number
  fontSize?: number
  color?: string
  // Rectangles only: drawn as a highlighter (multiply blend) instead of an opaque mask.
  highlight?: boolean
  // Number shown in the layer list for elements without text (see utils/numbering).
  n?: number
}

const SITE_URL = import.meta.env.VITE_SITE_URL as string | undefined

function App() {
  const { t, language, toggleLanguage } = useLanguage()
  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [pdfData, setPdfData] = useState<Uint8Array | null>(null)
  const [signatureImage, setSignatureImage] = useState<string | null>(
    () => safeGet('autosign_signature_image')
  )
  const [sigRatio, setSigRatio] = useState(0.4)
  // Every change to the added elements goes through the history, so it can be
  // undone (Cmd/Ctrl+Z, the header arrows, or the toast after a deletion).
  const { value: elements, set: setElements, undo, redo, reset: resetElements, canUndo, canRedo } = useHistory<SignatureElement[]>([])
  // Shown for a few seconds after a deletion, with a button to bring it back.
  const [deletedToast, setDeletedToast] = useState<number | null>(null)
  const [visiblePage, setVisiblePage] = useState(1)
  const [showOutlines, setShowOutlines] = useState(false)
  const [suggestedPlacements, setSuggestedPlacements] = useState<SignaturePlacement[]>([])
  const [zoom, setZoom] = useState(1)
  const [drawingMode, setDrawingMode] = useState(false)
  const [rectMode, setRectMode] = useState<RectTool | null>(null)
  const [penColor, setPenColor] = useState(DEFAULT_TEXT_COLOR)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [copiedElement, setCopiedElement] = useState<SignatureElement | null>(null)
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null)
  const pasteSourceRef = useRef<SignatureElement | null>(null)
  const lastPastedIdRef = useRef<string | null>(null)
  const elementsRef = useRef(elements)
  useEffect(() => { elementsRef.current = elements }, [elements])
  useEffect(() => {
    pasteSourceRef.current = copiedElement
    lastPastedIdRef.current = null
  }, [copiedElement])

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      // Toolbar controls that act on the selection must not clear it first.
      if (!target.closest('[data-draggable]') && !target.closest('[data-keep-selection]')) {
        setSelectedElementId(null)
      }
    }
    window.addEventListener('mousedown', handleMouseDown)
    return () => window.removeEventListener('mousedown', handleMouseDown)
  }, [])

  const handleDrawingModeOff = useCallback(() => setDrawingMode(false), [])
  const handleRectModeOff = useCallback(() => setRectMode(null), [])

  const hasSignature = useMemo(() => elements.some(e => e.type === 'signature'), [elements])
  // A spot found in a drawn box is sized to the signature image, so that it
  // fills the box whatever its proportions.
  const fittedPlacements = useMemo(
    () => suggestedPlacements.map(sp => sp.frame ? { ...sp, ...fitInFrame(sp.frame, sigRatio) } : sp),
    [suggestedPlacements, sigRatio],
  )
  const filteredPlacements = useMemo(
    () => hasSignature ? [] : fittedPlacements,
    [hasSignature, fittedPlacements],
  )

  useEffect(() => {
    if (!pdfData) return
    analyzePdfForSignature(pdfData).then(setSuggestedPlacements)
  }, [pdfData])

  // Compute signature image aspect ratio (height/width) — used for placement sizing.
  useEffect(() => {
    if (!signatureImage) return
    const img = new Image()
    img.onload = () => setSigRatio(img.naturalHeight / img.naturalWidth)
    img.src = signatureImage
  }, [signatureImage])

  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setZoom(z => Math.max(0.5, Math.min(2, z - e.deltaY * 0.002)))
    }
    window.addEventListener('wheel', handleWheel, { passive: false })
    return () => window.removeEventListener('wheel', handleWheel)
  }, [])

  const addElement = useCallback((element: SignatureElement) => {
    setElements(prev => [...prev, withNumber(prev, element)])
    // Once rendered, bring the new element into view if it is not entirely
    // on screen (another page, or out of a zoomed-in view).
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const node = document.querySelector(`[data-element-id="${element.id}"]`)
      const main = document.querySelector('main')
      if (!node || !main) return
      const r = node.getBoundingClientRect()
      const m = main.getBoundingClientRect()
      if (r.top < m.top || r.bottom > m.bottom || r.left < m.left || r.right > m.right) {
        node.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
      }
    }))
  }, [setElements])

  // Additions from the side panel are selected, so the new element is easy to
  // spot (outlined, with its toolbar) and can be moved or deleted at once.
  const addAndSelect = useCallback((element: SignatureElement) => {
    addElement(element)
    setSelectedElementId(element.id)
    // On phones the panel covers the page: close it to show what was added.
    if (window.matchMedia('(max-width: 639px)').matches) setSidebarOpen(false)
  }, [addElement])

  useEffect(() => {
    if (!copiedElement) return
    const handlePaste = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key !== 'v') return
      if (!pasteSourceRef.current) return
      e.preventDefault()
      const lastPasted = lastPastedIdRef.current
        ? elementsRef.current.find(el => el.id === lastPastedIdRef.current) ?? pasteSourceRef.current
        : pasteSourceRef.current
      const newX = Math.min(0.9, lastPasted.x + 0.02)
      const newY = Math.min(0.9, lastPasted.y + 0.02)
      const id = crypto.randomUUID()
      const pasted = { ...lastPasted, id, x: newX, y: newY }
      lastPastedIdRef.current = id
      pasteSourceRef.current = pasted
      setElements(prev => [...prev, withNumber(prev, pasted)])
    }
    window.addEventListener('keydown', handlePaste)
    return () => window.removeEventListener('keydown', handlePaste)
  }, [copiedElement, setElements])

  const handlePdfDrop = useCallback((file: File) => {
    setPdfFile(file)
    resetElements([])
    setDeletedToast(null)
    const reader = new FileReader()
    reader.onload = (e) => {
      const result = e.target?.result as ArrayBuffer
      setPdfData(new Uint8Array(result))
    }
    reader.onerror = () => alert(t('error.readFile'))
    reader.readAsArrayBuffer(file)
  }, [t, resetElements])

  const handleSignatureDrop = useCallback((dataUrl: string) => {
    setSignatureImage(dataUrl)
    safeSet('autosign_signature_image', dataUrl)
  }, [])

  const updateElement = useCallback((id: string, updates: Partial<SignatureElement>) => {
    // Updates to one element in a quick series (a drag, a resize, the colour
    // picker) make a single undo step; see useHistory.
    setElements(prev => prev.map(el => el.id === id ? { ...el, ...updates } : el), `update:${id}:${Object.keys(updates).sort().join(',')}`)
  }, [setElements])

  // The header swatch does double duty: it recolours the selected element when
  // there is one, and otherwise sets the colour future elements are created with.
  // Signatures keep their own image colours, so they are left alone.
  const selectedElement = useMemo(
    () => elements.find(e => e.id === selectedElementId) ?? null,
    [elements, selectedElementId],
  )
  const colorTarget = selectedElement && selectedElement.type !== 'signature' ? selectedElement : null

  // Recolouring the selected element leaves the colour of future elements
  // alone: otherwise turning a rectangle yellow made the next text yellow too,
  // barely visible on the page and invisible on that rectangle.
  const handleColorChange = useCallback((color: string) => {
    if (colorTarget) updateElement(colorTarget.id, { color })
    else setPenColor(color)
  }, [colorTarget, updateElement])

  // Layer order: see utils/layers. The layer list acts on any element, the
  // keyboard shortcuts on the selected one.
  const moveLayerOf = useCallback((id: string, move: LayerMove) => {
    setElements(prev => reorderElement(prev, id, move))
  }, [setElements])
  const moveToStack = useCallback((id: string, index: number) => {
    setElements(prev => moveToStackIndex(prev, id, index))
  }, [setElements])

  useEffect(() => {
    if (!selectedElementId) return
    const handleKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      if (isTypingInField()) return
      // e.code names the physical key, so this also works on layouts (AZERTY)
      // where [ and ] need extra modifiers to type.
      const up = e.code === 'BracketRight' || e.key === ']' || e.key === '}'
      const down = e.code === 'BracketLeft' || e.key === '[' || e.key === '{'
      if (!up && !down) return
      e.preventDefault() // Cmd+[ / Cmd+] would otherwise navigate back/forward
      moveLayerOf(selectedElementId, up ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward'))
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [selectedElementId, moveLayerOf])

  const removeElement = useCallback((id: string) => {
    setElements(prev => prev.filter(el => el.id !== id))
    setDeletedToast(Date.now())
  }, [setElements])

  const handleUndo = useCallback(() => {
    undo()
    setDeletedToast(null)
  }, [undo])

  useEffect(() => {
    if (deletedToast === null) return
    const timer = setTimeout(() => setDeletedToast(null), 6000)
    return () => clearTimeout(timer)
  }, [deletedToast])

  // Cmd/Ctrl+Z undoes, Cmd/Ctrl+Shift+Z or Ctrl+Y redoes. In a text field the
  // browser's own undo of the typing is kept. e.key (not e.code) so that the
  // shortcut follows the letter Z on AZERTY keyboards too.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      if (isTypingInField()) return
      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); handleUndo() }
      else if ((key === 'z' && e.shiftKey) || (key === 'y' && e.ctrlKey)) { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [handleUndo, redo])

  const handleReset = useCallback(() => {
    setPdfFile(null)
    setPdfData(null)
    setSignatureImage(null)
    resetElements([])
    setDeletedToast(null)
  }, [resetElements])

  // Language toggle pill (reused in both views)
  const langToggle = (
    <button
      onClick={toggleLanguage}
      className="flex items-center gap-1 px-1 py-0.5 rounded-full bg-gray-100 text-xs font-medium cursor-pointer hover:bg-gray-200 transition-colors"
    >
      <span className={`px-2 py-1 rounded-full transition-colors ${language === 'fr' ? 'bg-white shadow-sm text-gray-800' : 'text-gray-400'}`}>FR</span>
      <span className={`px-2 py-1 rounded-full transition-colors ${language === 'en' ? 'bg-white shadow-sm text-gray-800' : 'text-gray-400'}`}>EN</span>
    </button>
  )

  if (!pdfData) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-8 relative">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6">{langToggle}</div>
        <h1 className="text-3xl sm:text-4xl font-bold text-gray-800 mb-2">
          {SITE_URL ? <a href={SITE_URL} className="text-inherit no-underline hover:text-blue-600 transition-colors" style={{textDecoration:'none',color:'inherit'}}>Easy-pdfSign</a> : 'Easy-pdfSign'}
        </h1>
        <p className="text-gray-500 mb-3 text-center text-sm sm:text-base">{t('app.subtitle')}</p>
        {SITE_URL && <p className="mb-6 sm:mb-8 text-xs text-center"><a href={SITE_URL} className="text-gray-500 hover:text-blue-600 hover:border-blue-400 transition-colors border border-gray-300 rounded-full px-4 py-1.5" style={{textDecoration:'none'}}>{t('app.about')}</a></p>}
        {!SITE_URL && <div className="mb-3 sm:mb-5" />}
        <PDFDropZone onFileDrop={handlePdfDrop} />
        <p className="mt-6 sm:mt-8 text-xs text-gray-400 flex items-center gap-1.5 text-center">
          <span>&#x1F512;</span> {t('app.security')}
        </p>
      </div>
    )
  }

  return (
    <div
      className="h-screen flex flex-col overflow-hidden"
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }}
      onDrop={(e) => {
        const file = e.dataTransfer.files[0]
        if (file?.type === 'application/pdf') {
          e.preventDefault()
          e.stopPropagation()
          handlePdfDrop(file)
        }
      }}
    >
      {/* Header. On phones: one row with the menu, the title and the export,
          then the tools on a single row that scrolls sideways (it used to wrap
          onto five rows, a quarter of the screen). The order-* classes only
          apply there; from sm up the DOM order is the layout. */}
      <header className="bg-white border-b border-gray-200 px-3 sm:px-6 py-2 sm:py-3 flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
        {/* Sidebar toggle — mobile only */}
        <button
          onClick={() => setSidebarOpen(o => !o)}
          aria-label="Menu"
          className="order-1 sm:hidden px-3 py-1.5 text-xs border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer"
        >
          ☰
        </button>
        <div className="order-2 sm:order-none flex items-center gap-2 sm:gap-4 mr-auto">
          <h1 className="text-lg sm:text-xl font-bold text-gray-800 whitespace-nowrap">
            {SITE_URL ? <a href={SITE_URL} style={{textDecoration:'none',color:'inherit'}}>Easy-pdfSign</a> : 'Easy-pdfSign'}
          </h1>
          <span className="text-sm text-gray-400 truncate max-w-32 sm:max-w-64 hidden sm:inline">{pdfFile?.name}</span>
          <button
            onClick={handleReset}
            className="hidden sm:inline-block px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
          >
            {t('app.newPdf')}
          </button>
        </div>
        <div className="contents sm:flex sm:items-center sm:gap-3 sm:flex-wrap">
          <div
            data-tools-row
            className="order-4 sm:order-none w-full sm:w-auto flex items-center gap-2 sm:gap-3 overflow-x-auto sm:overflow-visible sm:flex-wrap [scrollbar-width:none] [&>*]:shrink-0"
          >
          {/* Drawing tools */}
          <div className="flex items-center gap-1.5 border border-gray-200 rounded-lg px-2 py-1">
            <button
              onClick={() => { setDrawingMode(d => !d); setRectMode(null) }}
              className={`px-2.5 py-1 text-xs sm:text-sm rounded transition-colors cursor-pointer ${
                drawingMode
                  ? 'bg-blue-100 text-blue-600 font-medium'
                  : 'text-gray-600 hover:text-gray-800 hover:bg-gray-100'
              }`}
            >
              {t('app.draw')}
            </button>
            <div className="w-px h-4 bg-gray-200" />
            <input
              type="color"
              data-keep-selection
              value={colorTarget?.color ?? penColor}
              onChange={(e) => handleColorChange(e.target.value)}
              className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
              title={t(colorTarget ? 'color.selected' : 'color.new')}
            />
            <div className="w-px h-4 bg-gray-200" />
            <button
              data-tool="mask"
              onClick={() => { setRectMode(r => r === 'mask' ? null : 'mask'); setDrawingMode(false) }}
              title={t('rect.hint')}
              aria-pressed={rectMode === 'mask'}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs sm:text-sm rounded transition-colors cursor-pointer ${
                rectMode === 'mask'
                  ? 'bg-blue-100 text-blue-600 font-medium'
                  : 'text-gray-600 hover:text-gray-800 hover:bg-gray-100'
              }`}
            >
              <span className="w-3 h-3 shrink-0 bg-white border border-gray-400 inline-block" />
              {t('rect.title')}
            </button>
            <button
              data-tool="highlight"
              onClick={() => { setRectMode(r => r === 'highlight' ? null : 'highlight'); setDrawingMode(false) }}
              title={t('highlight.hint')}
              aria-pressed={rectMode === 'highlight'}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs sm:text-sm rounded transition-colors cursor-pointer ${
                rectMode === 'highlight'
                  ? 'bg-blue-100 text-blue-600 font-medium'
                  : 'text-gray-600 hover:text-gray-800 hover:bg-gray-100'
              }`}
            >
              <span className="w-3 h-3 shrink-0 inline-block rounded-sm" style={{ backgroundColor: DEFAULT_HIGHLIGHT_COLOR }} />
              {t('highlight.title')}
            </button>
          </div>

          {/* Undo / redo */}
          <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden">
            <button
              data-undo
              onClick={handleUndo}
              disabled={!canUndo}
              title={t('undo')}
              aria-label={t('undo')}
              className="px-2.5 py-0.5 text-lg leading-none text-gray-600 enabled:hover:bg-gray-50 enabled:cursor-pointer disabled:text-gray-300 transition-colors"
            >
              ↶
            </button>
            <div className="w-px h-4 bg-gray-200" />
            <button
              data-redo
              onClick={redo}
              disabled={!canRedo}
              title={t('redo')}
              aria-label={t('redo')}
              className="px-2.5 py-0.5 text-lg leading-none text-gray-600 enabled:hover:bg-gray-50 enabled:cursor-pointer disabled:text-gray-300 transition-colors"
            >
              ↷
            </button>
          </div>

          {/* View options */}
          <div className="flex items-center gap-1 border border-gray-200 rounded-lg overflow-hidden">
            <button
              onClick={() => setShowOutlines(o => !o)}
              className={`px-2.5 py-1.5 text-xs sm:text-sm transition-colors cursor-pointer ${
                showOutlines
                  ? 'bg-blue-100 text-blue-600 font-medium'
                  : 'text-gray-600 hover:text-gray-800 hover:bg-gray-50'
              }`}
            >
              {t('app.outlines')}
            </button>
            <div className="w-px h-4 bg-gray-200" />
            <button
              onClick={() => setZoom(z => Math.max(0.5, z - 0.25))}
              className="px-2 py-1.5 text-xs sm:text-sm text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
            >
              −
            </button>
            <span className="text-xs text-gray-500 w-9 sm:w-10 text-center tabular-nums">{Math.round(zoom * 100)}%</span>
            <button
              onClick={() => setZoom(z => Math.min(2, z + 0.25))}
              className="px-2 py-1.5 text-xs sm:text-sm text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
            >
              +
            </button>
          </div>

          {/* On phones, the rest of the row (stateless, so simply rendered twice). */}
          <button
            onClick={handleReset}
            className="sm:hidden px-3 py-1.5 text-xs text-gray-600 border border-gray-300 rounded-lg cursor-pointer"
          >
            {t('app.newPdf')}
          </button>
          <div className="sm:hidden">{langToggle}</div>
          </div>

          {/* Actions */}
          <div className="order-3 sm:order-none">
            <ExportButton pdfData={pdfData} elements={elements} fileName={pdfFile?.name || 'signed.pdf'} />
          </div>
          <div className="hidden sm:block">{langToggle}</div>
        </div>
      </header>

      <div className="relative flex flex-1 overflow-hidden">
        {/* Side panel. From sm up, a column beside the pages, always shown (the
            toggle is hidden there). On phones, a drawer over the pages: as a
            column it took 256 of 375px and left the page tiny. */}
        {sidebarOpen && (
          <div
            data-drawer-backdrop
            onClick={() => setSidebarOpen(false)}
            className="sm:hidden absolute inset-0 z-30 bg-black/30"
          />
        )}
        <aside
          data-drawer={sidebarOpen ? 'open' : 'closed'}
          className={`absolute inset-y-0 left-0 z-40 w-72 max-w-[85vw] shadow-xl transition-transform duration-200 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          } sm:static sm:z-auto sm:max-w-none sm:shadow-none sm:translate-x-0 sm:transition-none bg-white border-r border-gray-200 overflow-y-auto overflow-x-hidden shrink-0`}
        >
          <div className="p-4">
            <SignaturePanel
              signatureImage={signatureImage}
              sigRatio={sigRatio}
              onSignatureDrop={handleSignatureDrop}
              onAddElement={addAndSelect}
              elements={elements}
              onRemoveElement={removeElement}
              selectedElementId={selectedElementId}
              onSelectElement={setSelectedElementId}
              onMoveLayer={moveLayerOf}
              onMoveToStackIndex={moveToStack}
              visiblePage={visiblePage}
              suggestedPlacements={fittedPlacements}
              penColor={penColor}
            />
          </div>
        </aside>

        <main className="flex-1 overflow-auto bg-gray-100 p-3 sm:p-6 relative">
          <PDFViewer
            pdfData={pdfData}
            elements={elements}
            onUpdateElement={updateElement}
            onRemoveElement={removeElement}
            onVisiblePageChange={setVisiblePage}
            onAddElement={addElement}
            onSignatureImageSet={handleSignatureDrop}
            showOutlines={showOutlines}
            suggestedPlacements={filteredPlacements}
            signatureImage={signatureImage}
            sigRatio={sigRatio}
            zoom={zoom}
            drawingMode={drawingMode}
            penColor={penColor}
            onDrawingModeOff={handleDrawingModeOff}
            rectMode={rectMode}
            onRectModeOff={handleRectModeOff}
            onCopy={setCopiedElement}
            selectedElementId={selectedElementId}
            onSelectElement={setSelectedElementId}
          />
          {/* Below the pages, in the flow: fixed at the bottom of the screen it
              covered the side panel's fields on phones and the page itself. */}
          <p data-privacy-note className="mt-2 text-[10px] text-gray-400 text-center">
            <span>&#x1F512;</span> {t('app.security')}
          </p>
          {deletedToast !== null && (
            <div
              data-undo-toast
              role="status"
              className="fixed bottom-10 left-[60%] -translate-x-1/2 z-30 max-w-[calc(100vw-2rem)] flex items-center gap-3 rounded-full bg-gray-800 text-white text-sm pl-4 pr-1.5 py-1.5 shadow-lg"
            >
              <span>{t('undo.deleted')}</span>
              <button
                onClick={handleUndo}
                className="rounded-full px-3 py-1 font-medium text-blue-300 hover:bg-white/10 cursor-pointer"
              >
                {t('undo')}
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default App
