import { useState, useCallback, useRef } from 'react'
import type { SignatureElement } from '../App'
import type { SignaturePlacement } from '../utils/pdfAnalysis'
import { useLanguage } from '../i18n'
import { LayerList } from './LayerList'
import type { LayerMove } from '../utils/layers'
import type { TranslationKey } from '../i18n/translations'
import { safeGet, safeSet } from '../utils/storage'
import { getPageArea, getVisibleArea, measuredBoxes } from '../utils/viewport'
import { findFreeSpot, fitX, type Box } from '../utils/placement'
import {
  DEFAULT_SIG_WIDTH_NO_DETECTION,
  FALLBACK_SIG_X,
  FALLBACK_SIG_Y,
  TEXT_FIELD_X,
} from '../utils/constants'

// Enter adds the element, from every field (it used to work in "Texte" only).
// Height a new text takes on screen at the default size (the stored height is
// nominal), as a fraction of the page width: used to stack additions.
const NEW_TEXT_HEIGHT = 0.035

// The analysis trace is for development only: add ?debug to the URL.
const SHOW_ANALYSIS_DEBUG = new URLSearchParams(window.location.search).has('debug')

function FieldInput({ label, value, onChange, onAdd, placeholder }: {
  label: TranslationKey
  value: string
  onChange: (v: string) => void
  onAdd: () => void
  placeholder: TranslationKey
}) {
  const { t } = useLanguage()
  return (
    <section>
      <h3 className="text-sm font-semibold text-gray-700 mb-2 uppercase tracking-wide">{t(label)}</h3>
      <div className="flex gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onAdd() }}
          // 16px on phones: readable, and iOS does not zoom in on focus.
          className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          placeholder={t(placeholder)}
        />
        <button
          onClick={onAdd}
          className="px-3 py-2 bg-green-600 text-white rounded-lg text-sm hover:bg-green-700 transition-colors cursor-pointer"
        >
          +
        </button>
      </div>
    </section>
  )
}

interface Props {
  signatureImage: string | null
  sigRatio: number
  onSignatureDrop: (dataUrl: string) => void
  onAddElement: (element: SignatureElement) => void
  elements: SignatureElement[]
  onRemoveElement: (id: string) => void
  selectedElementId: string | null
  onSelectElement: (id: string) => void
  onMoveLayer: (id: string, move: LayerMove) => void
  onMoveToStackIndex: (id: string, index: number) => void
  visiblePage: number
  suggestedPlacements: SignaturePlacement[]
  penColor: string
}

export function SignaturePanel({
  signatureImage,
  sigRatio,
  onSignatureDrop,
  onAddElement,
  elements,
  onRemoveElement,
  selectedElementId,
  onSelectElement,
  onMoveLayer,
  onMoveToStackIndex,
  visiblePage,
  suggestedPlacements,
  penColor,
}: Props) {
  const suggestedPlacement = suggestedPlacements[0] ?? null
  const hasDetection = suggestedPlacement !== null
  const { t, language } = useLanguage()
  const [isDragOver, setIsDragOver] = useState(false)
  const [dateText, setDateText] = useState(
    new Date().toLocaleDateString(language === 'fr' ? 'fr-FR' : 'en-GB')
  )
  const [nameText, setNameText] = useState(
    () => safeGet('autosign_name') || ''
  )
  const [locationText, setLocationText] = useState(
    () => safeGet('autosign_location') || ''
  )
  const [freeText, setFreeText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const handleImageFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string
      onSignatureDrop(dataUrl)
    }
    reader.onerror = () => alert(t('error.readFile'))
    reader.readAsDataURL(file)
  }, [onSignatureDrop, t])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    const file = e.dataTransfer.files[0]
    if (file) handleImageFile(file)
  }, [handleImageFile])

  const handleFileSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleImageFile(file)
  }, [handleImageFile])

  // Moves a wanted box off the elements already on its page (see
  // utils/placement), within the part of the page on screen.
  const freeSpot = useCallback((wanted: Box, area = getVisibleArea(wanted.page)) => {
    const others = measuredBoxes(elements.filter(el => el.page === wanted.page))
    return findFreeSpot(wanted, others, area)
  }, [elements])

  const placeSignature = useCallback(() => {
    if (!signatureImage) return
    const page = hasDetection ? suggestedPlacement!.page : (visiblePage || 1)
    const sw = hasDetection ? suggestedPlacement!.width : DEFAULT_SIG_WIDTH_NO_DETECTION
    const wanted = {
      page,
      x: hasDetection ? suggestedPlacement!.x : FALLBACK_SIG_X,
      y: hasDetection ? suggestedPlacement!.y : FALLBACK_SIG_Y,
      width: sw,
      height: sw * sigRatio,
    }
    // The detected spot (or the usual bottom-right one) is kept even when off
    // screen, since the viewer scrolls to it; a second signature goes next to
    // the first instead of exactly on top of it, anywhere on that page.
    const spot = freeSpot(wanted, getPageArea(page))
    onAddElement({
      id: crypto.randomUUID(),
      type: 'signature',
      x: spot.x,
      y: spot.y,
      width: sw,
      height: sw * sigRatio,
      content: signatureImage,
      page,
    })
  }, [signatureImage, hasDetection, visiblePage, onAddElement, suggestedPlacement, sigRatio, freeSpot])

  // Build a text-like element (date / name / location / text / check / cross).
  // It goes in the middle of what is on screen, at the usual left margin when
  // that is visible, and below the previous additions rather than on them.
  // Color follows the pen.
  const createTextElement = useCallback(
    (type: SignatureElement['type'], content: string, width: number): SignatureElement => {
      const area = getVisibleArea(visiblePage)
      const spot = freeSpot({
        page: visiblePage,
        x: fitX(TEXT_FIELD_X, width, area),
        y: (area.top + area.bottom) / 2,
        width,
        height: NEW_TEXT_HEIGHT,
      }, area)
      return {
        id: crypto.randomUUID(),
        type,
        x: spot.x,
        y: spot.y,
        width,
        height: 0.025,
        content,
        page: visiblePage,
        color: penColor,
      }
    },
    [visiblePage, penColor, freeSpot],
  )

  const addDate = useCallback(() => {
    if (!dateText.trim()) return
    onAddElement(createTextElement('date', dateText, 0.2))
  }, [dateText, onAddElement, createTextElement])

  const addName = useCallback(() => {
    if (!nameText.trim()) return
    safeSet('autosign_name', nameText.trim())
    onAddElement(createTextElement('name', nameText, 0.25))
  }, [nameText, onAddElement, createTextElement])

  const addLocation = useCallback(() => {
    if (!locationText.trim()) return
    safeSet('autosign_location', locationText.trim())
    onAddElement(createTextElement('location', locationText, 0.25))
  }, [locationText, onAddElement, createTextElement])

  const addCheck = useCallback((type: 'check' | 'cross') => {
    onAddElement(createTextElement(type, type === 'check' ? '✓' : '✗', 0.025))
  }, [onAddElement, createTextElement])

  const addFreeText = useCallback(() => {
    if (!freeText.trim()) return
    onAddElement(createTextElement('text', freeText, 0.3))
    setFreeText('')
  }, [freeText, onAddElement, createTextElement])

  const signatures = elements.filter(e => e.type === 'signature')

  return (
    <div className="flex flex-col gap-5">
      <section>
        <h3 className="text-sm font-semibold text-gray-700 mb-2 uppercase tracking-wide">{t('signature.title')}</h3>
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragOver(true) }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          className={`
            p-4 rounded-xl border-2 border-dashed cursor-pointer text-center transition-all
            ${isDragOver ? 'border-blue-500 bg-blue-50' : 'border-gray-300 hover:border-gray-400'}
          `}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            onChange={handleFileSelect}
            className="hidden"
          />
          {signatureImage ? (
            <img
              src={signatureImage}
              alt="Signature"
              className="max-h-16 mx-auto cursor-grab"
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-signature', signatureImage)}
            />
          ) : (
            <div>
              <p className="text-sm text-gray-500">{t('signature.dropHint')}</p>
              <p className="text-xs text-gray-400 mt-1">{t('signature.format')}</p>
            </div>
          )}
        </div>
        {signatureImage && (
          <button
            onClick={placeSignature}
            className="mt-2 w-full py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors cursor-pointer"
          >
            {signatures.length > 0 ? t('signature.placeAnother') : hasDetection ? t('signature.place') : t('signature.placeOnPage')}
          </button>
        )}
        {signatureImage && signatures.length === 0 && suggestedPlacement && (
          // Says, in plain words, where the button will put the signature
          // (nothing while the analysis runs: it always ends with a result).
          <p data-placement-info className="mt-1.5 text-[11px] text-gray-500 text-center">
            {suggestedPlacement.confidence !== 'none'
              ? t(suggestedPlacement.confidence === 'low' ? 'analysis.maybe' : 'analysis.found')
                  .replace('{page}', String(suggestedPlacement.page))
                  .replace('{text}', (suggestedPlacement.matchedText ?? suggestedPlacement.keyword ?? '').trim())
              : t('analysis.fallback')}
          </p>
        )}
        {suggestedPlacement && SHOW_ANALYSIS_DEBUG && (
          <pre className="mt-1 text-[10px] text-gray-400 leading-tight whitespace-pre-wrap max-h-32 overflow-y-auto">
            {suggestedPlacement.debug.join('\n')}
          </pre>
        )}
        <p className="mt-2 text-[11px] text-gray-400 text-center">{t('signature.dragHint')}</p>
      </section>

      <FieldInput label="name.title" value={nameText} onChange={setNameText} onAdd={addName} placeholder="name.placeholder" />
      <FieldInput label="date.title" value={dateText} onChange={setDateText} onAdd={addDate} placeholder="date.placeholder" />
      <FieldInput label="location.title" value={locationText} onChange={setLocationText} onAdd={addLocation} placeholder="location.placeholder" />
      <FieldInput label="text.title" value={freeText} onChange={setFreeText} onAdd={addFreeText} placeholder="text.placeholder" />

      <section>
        <h3 className="text-sm font-semibold text-gray-700 mb-2 uppercase tracking-wide">{t('checkbox.title')}</h3>
        <div className="flex gap-2">
          <button
            onClick={() => addCheck('check')}
            className="w-8 h-8 flex items-center justify-center bg-green-600 text-white rounded text-base font-bold hover:bg-green-700 transition-colors cursor-pointer"
          >
            ✓
          </button>
          <button
            onClick={() => addCheck('cross')}
            className="w-8 h-8 flex items-center justify-center bg-red-500 text-white rounded text-base font-bold hover:bg-red-600 transition-colors cursor-pointer"
          >
            ✗
          </button>
        </div>
      </section>

      {elements.length > 0 && (
        <section>
          <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">{t('elements.title')}</h3>
          <p className="text-[11px] text-gray-400 mb-2">{t('elements.order')}</p>
          <LayerList
            elements={elements}
            selectedElementId={selectedElementId}
            onSelectElement={onSelectElement}
            onRemoveElement={onRemoveElement}
            onMoveLayer={onMoveLayer}
            onMoveToStackIndex={onMoveToStackIndex}
          />
        </section>
      )}
    </div>
  )
}
