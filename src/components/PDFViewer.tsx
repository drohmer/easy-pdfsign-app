import { useState, useCallback, useRef, useEffect, useMemo, memo } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import { DraggableElement } from './DraggableElement'
import { DrawingCanvas } from './DrawingCanvas'
import { RectDrawOverlay } from './RectDrawOverlay'
import { draftToBox, type RectDraft } from '../utils/rectDraft'
import { useScrollAnchor } from '../utils/useScrollAnchor'
import type { SignatureElement } from '../App'
import type { SignaturePlacement } from '../utils/pdfAnalysis'
import { useLanguage } from '../i18n'
import { DEFAULT_HIGHLIGHT_COLOR, DEFAULT_RECT_COLOR, DEFAULT_SIG_WIDTH_DROP, type RectTool } from '../utils/constants'

pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

interface ElementProps {
  elements: SignatureElement[]
  onAddElement: (element: SignatureElement) => void
  onUpdateElement: (id: string, updates: Partial<SignatureElement>) => void
  onRemoveElement: (id: string) => void
  selectedElementId: string | null
  onSelectElement: (id: string | null) => void
  onCopy: (element: SignatureElement) => void
}

interface DrawingProps {
  drawingMode: boolean
  penColor: string
  onDrawingModeOff: () => void
  rectMode: RectTool | null
  onRectModeOff: () => void
}

interface Props extends ElementProps, DrawingProps {
  pdfData: Uint8Array
  signatureImage: string | null
  sigRatio: number
  suggestedPlacements: SignaturePlacement[]
  zoom: number
  showOutlines: boolean
  onVisiblePageChange: (page: number) => void
  onSignatureImageSet: (dataUrl: string) => void
}

function PageDrawingOverlay({ pageNumber, pageWidth, penColor, onDrawingComplete, onCancel }: {
  pageNumber: number
  pageWidth: number
  penColor: string
  onDrawingComplete: (page: number, dataUrl: string, x: number, y: number, w: number, h: number) => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    if (ref.current?.parentElement) {
      setHeight(ref.current.parentElement.clientHeight)
    }
  }, [pageWidth])

  const handleComplete = useCallback(
    (dataUrl: string, x: number, y: number, w: number, h: number) => onDrawingComplete(pageNumber, dataUrl, x, y, w, h),
    [pageNumber, onDrawingComplete],
  )

  return (
    <div ref={ref} className="absolute inset-0">
      {height > 0 && (
        <DrawingCanvas
          pageWidth={pageWidth}
          pageHeight={height}
          color={penColor}
          onDrawingComplete={handleComplete}
          onCancel={onCancel}
        />
      )}
    </div>
  )
}

export const PDFViewer = memo(function PDFViewer({ pdfData, elements, onUpdateElement, onRemoveElement, onVisiblePageChange, onAddElement, onSignatureImageSet, showOutlines, suggestedPlacements, signatureImage, sigRatio, zoom, drawingMode, penColor, onDrawingModeOff, rectMode, onRectModeOff, onCopy, selectedElementId, onSelectElement }: Props) {
  const { t } = useLanguage()
  const [numPages, setNumPages] = useState(0)
  const [pageWidth, setPageWidth] = useState(612)
  const containerRef = useRef<HTMLDivElement>(null)
  useScrollAnchor(containerRef, pageWidth, numPages)
  // Height/width of each page, known once pdf.js has loaded it. The page
  // boxes get their height from it: react-pdf shrinks a page while it redraws
  // at a new width, and without a fixed height the document would collapse
  // for a moment on every zoom step and the browser would scroll back up.
  const [pageRatios, setPageRatios] = useState<Record<number, number>>({})

  // Panning (grab to scroll) — only when zoomed in and not drawing
  const isPanning = useRef(false)
  const panStart = useRef({ x: 0, y: 0, scrollX: 0, scrollY: 0 })
  const toolActive = drawingMode || rectMode !== null

  useEffect(() => {
    if (toolActive) return
    const scrollEl = containerRef.current?.closest('main') as HTMLElement | null
    if (!scrollEl) return

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      const target = e.target as HTMLElement
      // Don't pan when clicking on interactive elements
      if (target.closest('[data-resize]') || target.closest('[data-fontsize]') ||
          target.closest('button') || target.closest('input') ||
          target.closest('canvas.cursor-crosshair') || // only block drawing canvas, not PDF canvas
          target.closest('[data-draggable]')) return

      isPanning.current = true
      panStart.current = { x: e.clientX, y: e.clientY, scrollX: scrollEl.scrollLeft, scrollY: scrollEl.scrollTop }
      document.body.style.cursor = 'grabbing'
      document.body.style.userSelect = 'none'
    }

    const onMouseMove = (e: MouseEvent) => {
      if (!isPanning.current) return
      e.preventDefault()
      scrollEl.scrollLeft = panStart.current.scrollX - (e.clientX - panStart.current.x)
      scrollEl.scrollTop = panStart.current.scrollY - (e.clientY - panStart.current.y)
    }

    const onMouseUp = () => {
      if (!isPanning.current) return
      isPanning.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    scrollEl.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      scrollEl.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [toolActive])

  // Pass a copy to react-pdf so the original Uint8Array isn't detached by the worker
  const pdfFile = useMemo(() => ({ data: pdfData.slice() }), [pdfData])

  const onDocumentLoadSuccess = useCallback(({ numPages: n }: { numPages: number }) => {
    setNumPages(n)
    setPageRatios({})
  }, [])

  useEffect(() => {
    const updateWidth = () => {
      if (containerRef.current) {
        const available = containerRef.current.clientWidth - 48
        const base = Math.min(available, 800)
        const w = Math.round(base * zoom)
        setPageWidth(w)
      }
    }
    updateWidth()
    // Follow the container rather than the window: opening or closing the
    // sidebar changes the room for the pages without any window resize
    // (on phones the pages used to stay tiny after closing it).
    const container = containerRef.current
    if (!container) return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(updateWidth)
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [zoom])

  // Track which page is most visible in the viewport
  useEffect(() => {
    if (numPages === 0) return
    const container = containerRef.current
    if (!container) return

    const observer = new IntersectionObserver(
      (entries) => {
        let bestPage = 1
        let bestRatio = 0
        for (const entry of entries) {
          const page = Number((entry.target as HTMLElement).dataset.page)
          if (entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio
            bestPage = page
          }
        }
        if (bestRatio > 0) onVisiblePageChange(bestPage)
      },
      { root: container.closest('main'), threshold: [0, 0.25, 0.5, 0.75, 1] }
    )

    const pageDivs = container.querySelectorAll('[data-page]')
    pageDivs.forEach(div => observer.observe(div))
    return () => observer.disconnect()
  }, [numPages, onVisiblePageChange])

  const placeImageOnPage = useCallback((dataUrl: string, pageNumber: number, cursorX: number, cursorY: number) => {
    const img = new Image()
    img.onload = () => {
      const sigWidth = DEFAULT_SIG_WIDTH_DROP
      const sigHeight = sigWidth * (img.naturalHeight / img.naturalWidth)
      onAddElement({
        id: crypto.randomUUID(),
        type: 'signature',
        x: Math.max(0, Math.min(1 - sigWidth, cursorX - sigWidth / 2)),
        y: Math.max(0, cursorY - sigHeight / 2),
        width: sigWidth,
        height: sigHeight,
        content: dataUrl,
        page: pageNumber,
      })
    }
    img.src = dataUrl
  }, [onAddElement])

  const handlePageDrop = useCallback((e: React.DragEvent, pageNumber: number) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const cursorX = (e.clientX - rect.left) / pageWidth
    const cursorY = (e.clientY - rect.top) / pageWidth

    const sigDataUrl = e.dataTransfer.getData('application/x-signature')
    if (sigDataUrl) {
      e.preventDefault()
      e.stopPropagation()
      placeImageOnPage(sigDataUrl, pageNumber, cursorX, cursorY)
      return
    }

    const file = e.dataTransfer.files[0]
    if (!file || !file.type.startsWith('image/')) return
    e.preventDefault()
    e.stopPropagation()

    const reader = new FileReader()
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string
      onSignatureImageSet(dataUrl)
      placeImageOnPage(dataUrl, pageNumber, cursorX, cursorY)
    }
    reader.onerror = () => alert(t('error.readFile'))
    reader.readAsDataURL(file)
  }, [pageWidth, placeImageOnPage, onSignatureImageSet, t])

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }, [])

  const handleDrawingComplete = useCallback((pageNumber: number, dataUrl: string, x: number, y: number, w: number, h: number) => {
    onAddElement({
      id: crypto.randomUUID(),
      type: 'drawing',
      x, y,
      width: w,
      height: h,
      content: dataUrl,
      page: pageNumber,
      // The stroke is already baked into the PNG with this colour, but the
      // preview recolours via a CSS mask and the export only recolours when
      // `color` is set — without it the two disagree and the pen colour is
      // ignored on screen.
      color: penColor,
    })
  }, [onAddElement, penColor])

  // Rectangle tool: the rectangle being traced, if any (see RectDrawOverlay).
  const [rectDraft, setRectDraft] = useState<RectDraft | null>(null)
  const rectDraftRef = useRef(rectDraft)
  useEffect(() => { rectDraftRef.current = rectDraft }, [rectDraft])
  // Leaving or re-entering the tool starts from a clean slate.
  const [prevRectMode, setPrevRectMode] = useState(rectMode)
  if (rectMode !== prevRectMode) {
    setPrevRectMode(rectMode)
    setRectDraft(null)
  }

  // Escape drops the corner already placed; with nothing in progress it
  // leaves the tool, like it does for free drawing.
  useEffect(() => {
    if (!rectMode) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (rectDraftRef.current) setRectDraft(null)
      else onRectModeOff()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [rectMode, onRectModeOff])

  // It defaults to white (the "mask something out" case); the colour is then
  // editable from the header swatch, which acts on the selection — so the new
  // rectangle is selected straight away.
  const handleRectComplete = useCallback((draft: RectDraft) => {
    const id = crypto.randomUUID()
    onAddElement({
      id,
      type: 'rect',
      ...draftToBox(draft),
      content: '',
      page: draft.page,
      ...(rectMode === 'highlight'
        ? { color: DEFAULT_HIGHLIGHT_COLOR, highlight: true }
        : { color: DEFAULT_RECT_COLOR }),
    })
    setRectDraft(null)
    onRectModeOff()
    onSelectElement(id)
  }, [onAddElement, onRectModeOff, onSelectElement, rectMode])

  return (
    <div ref={containerRef} className={`flex flex-col gap-6 ${!toolActive && zoom > 1 ? 'cursor-grab' : ''}`}>
      {rectMode && (
        // Step banner, kept in view while scrolling; zero height and a negative
        // margin so it neither pushes the pages down nor adds a flex gap.
        <div className="sticky top-0 z-20 h-0 -mb-6 flex items-start justify-center pointer-events-none">
          <div
            data-rect-hint
            role="status"
            className="pointer-events-auto mt-1 mx-2 max-w-full flex items-center gap-3 rounded-2xl bg-blue-600 text-white text-xs sm:text-sm leading-snug shadow-lg pl-4 pr-1.5 py-1.5"
          >
            <span className="flex items-center gap-2">
              <span className="w-3 h-3 shrink-0 border-2 border-dashed border-white" />
              {t(rectDraft ? 'rect.step2' : rectMode === 'highlight' ? 'highlight.step1' : 'rect.step1')}
            </span>
            <button
              onClick={onRectModeOff}
              className="shrink-0 rounded-full bg-white/20 hover:bg-white/30 px-3 py-0.5 cursor-pointer"
            >
              {t('rect.cancel')}
            </button>
          </div>
        </div>
      )}
      <Document
        file={pdfFile}
        onLoadSuccess={onDocumentLoadSuccess}
        loading={
          <div className="flex items-center justify-center p-12">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-blue-500 border-t-transparent" />
          </div>
        }
      >
        {Array.from({ length: numPages }, (_, i) => (
          <div key={i}>
          {i > 0 && (
            <div className="flex items-center gap-3 py-3 select-none" style={{ width: pageWidth, margin: '0 auto' }}>
              <div className="flex-1 h-px bg-gray-300" />
              <span className="text-xs text-gray-400">Page {i + 1}</span>
              <div className="flex-1 h-px bg-gray-300" />
            </div>
          )}
          <div
            data-page={i + 1}
            className="relative mb-10 shadow-lg bg-white"
            style={{ width: pageWidth, height: pageRatios[i + 1] ? pageWidth * pageRatios[i + 1] : undefined, margin: '0 auto' }}
            onDrop={(e) => handlePageDrop(e, i + 1)}
            onDragOver={handleDragOver}
          >
            <div className="absolute -top-5 left-0 text-[10px] text-gray-400 select-none">
              {i + 1} / {numPages}
            </div>
            <Page
              pageNumber={i + 1}
              width={pageWidth}
              onLoadSuccess={(page) => {
                const ratio = page.height / page.width // as rendered, so rotation included
                setPageRatios(prev => prev[i + 1] === ratio ? prev : { ...prev, [i + 1]: ratio })
              }}
              renderTextLayer={false}
              renderAnnotationLayer={false}
            />
            {suggestedPlacements
              .filter(sp => sp.confidence !== 'none' && sp.page === i + 1)
              .map((sp, idx) => {
                const sw = sp.width ?? 0.2
                const sh = signatureImage ? sw * sigRatio : (sp.height ?? 0.06)
                return (
                  <div
                    key={`sp-${idx}`}
                    onClick={() => {
                      if (!signatureImage) return
                      onAddElement({
                        id: crypto.randomUUID(),
                        type: 'signature',
                        x: sp.x,
                        y: sp.y,
                        width: sw,
                        height: sh,
                        content: signatureImage,
                        page: sp.page,
                      })
                    }}
                    className={`absolute border-2 border-dashed rounded flex items-center justify-center transition-all duration-150 ${
                      signatureImage
                        ? 'border-blue-400 bg-blue-50/30 cursor-pointer hover:bg-blue-100/50 hover:border-blue-500 hover:shadow-md hover:scale-[1.03]'
                        : 'border-gray-300 bg-gray-50/20'
                    }`}
                    style={{
                      left: sp.x * pageWidth,
                      top: sp.y * pageWidth,
                      width: sw * pageWidth,
                      height: sh * pageWidth,
                    }}
                  >
                    <span className={`text-[10px] whitespace-nowrap ${signatureImage ? 'text-blue-400' : 'text-gray-400'}`}>
                      {signatureImage ? t('signature.place') : t('signature.title')}
                    </span>
                  </div>
                )
              })}
            {elements
              .filter(el => el.page === i + 1)
              .map(el => (
                <DraggableElement
                  key={el.id}
                  element={el}
                  containerWidth={pageWidth}
                  onUpdate={(updates) => onUpdateElement(el.id, updates)}
                  onDelete={() => onRemoveElement(el.id)}
                  onCopy={onCopy}
                  isSelected={selectedElementId === el.id}
                  onSelect={() => onSelectElement(el.id)}
                  onDeselect={() => onSelectElement(null)}
                  showOutline={showOutlines}
                />
              ))
            }
            {drawingMode && (
              <PageDrawingOverlay
                pageNumber={i + 1}
                pageWidth={pageWidth}
                penColor={penColor}
                onDrawingComplete={handleDrawingComplete}
                onCancel={onDrawingModeOff}
              />
            )}
            {rectMode && (
              <RectDrawOverlay
                pageNumber={i + 1}
                pageWidth={pageWidth}
                draft={rectDraft}
                onDraftChange={setRectDraft}
                onComplete={handleRectComplete}
                highlight={rectMode === 'highlight'}
              />
            )}
          </div>
          </div>
        ))}
      </Document>
    </div>
  )
})
