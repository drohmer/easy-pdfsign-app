import { useCallback, useState } from 'react'
import { PDFDocument } from 'pdf-lib'
import { pdfjs } from 'react-pdf'
import type { SignatureElement } from '../App'
import { useLanguage } from '../i18n'
import { DEFAULT_RECT_COLOR, DEFAULT_TEXT_COLOR, TEXT_FONT_FAMILY, TEXT_REF_PAGE_WIDTH } from '../utils/constants'

interface Props {
  pdfData: Uint8Array
  elements: SignatureElement[]
  fileName: string
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = src
  })
}

export function ExportButton({ pdfData, elements, fileName }: Props) {
  const { t } = useLanguage()
  const [exporting, setExporting] = useState(false)

  const handleExport = useCallback(async () => {
    setExporting(true)

    try {
      const srcDoc = await pdfjs.getDocument({ data: pdfData.slice() }).promise
      const numPages = srcDoc.numPages

      // Render the export canvas at the SAME proportions as the display,
      // but at higher resolution (qualityScale multiplier).
      const qualityScale = 3
      const outDoc = await PDFDocument.create()

      for (let i = 1; i <= numPages; i++) {
        const pdfPage = await srcDoc.getPage(i)
        const nativeViewport = pdfPage.getViewport({ scale: 1 })
        const nativeW = nativeViewport.width
        const nativeH = nativeViewport.height

        // Rendered as if the page were displayed at the reference width, not
        // at the current zoom: element coordinates and text sizes are all
        // relative to the page, so the result (and its resolution) no longer
        // depends on the zoom level when exporting.
        const displayPageWidth = TEXT_REF_PAGE_WIDTH
        // We render the canvas at qualityScale × display size.
        const canvasScale = (displayPageWidth / nativeW) * qualityScale
        const renderViewport = pdfPage.getViewport({ scale: canvasScale })
        const canvas = document.createElement('canvas')
        canvas.width = renderViewport.width
        canvas.height = renderViewport.height
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas 2D context unavailable')
        await pdfPage.render({ canvasContext: ctx, viewport: renderViewport, canvas } as never).promise

        // Element coordinates are fractions of displayPageWidth.
        // On this canvas: pixel = fraction * displayPageWidth * qualityScale
        const cw = displayPageWidth * qualityScale

        const pageElements = elements.filter((el) => el.page === i)
        for (const el of pageElements) {
          const x = el.x * cw
          const y = el.y * cw
          const w = el.width * cw
          const h = el.height * cw

          if (el.type === 'rect') {
            ctx.fillStyle = el.color || DEFAULT_RECT_COLOR
            // Same blend as on screen for highlights (see DraggableElement).
            ctx.globalCompositeOperation = el.highlight ? 'multiply' : 'source-over'
            ctx.fillRect(x, y, w, h)
            ctx.globalCompositeOperation = 'source-over'
          } else if (el.type === 'signature' || el.type === 'drawing') {
            const img = await loadImage(el.content)
            // Preserve aspect ratio like CSS object-contain
            const imgRatio = img.naturalWidth / img.naturalHeight
            const boxRatio = w / h
            let drawW = w, drawH = h, drawX = x, drawY = y
            if (imgRatio > boxRatio) {
              drawH = w / imgRatio
              drawY = y + (h - drawH) / 2
            } else {
              drawW = h * imgRatio
              drawX = x + (w - drawW) / 2
            }

            // For drawings with a custom color, recolor the image
            if (el.type === 'drawing' && el.color) {
              const recolor = document.createElement('canvas')
              recolor.width = img.naturalWidth
              recolor.height = img.naturalHeight
              const rctx = recolor.getContext('2d')
              if (!rctx) throw new Error('Canvas 2D context unavailable')

              rctx.drawImage(img, 0, 0)
              const idata = rctx.getImageData(0, 0, recolor.width, recolor.height)
              const r = parseInt(el.color.slice(1, 3), 16)
              const g = parseInt(el.color.slice(3, 5), 16)
              const b = parseInt(el.color.slice(5, 7), 16)
              for (let p = 0; p < idata.data.length; p += 4) {
                if (idata.data[p + 3] > 0) {
                  idata.data[p] = r
                  idata.data[p + 1] = g
                  idata.data[p + 2] = b
                }
              }
              rctx.putImageData(idata, 0, 0)
              ctx.drawImage(recolor, drawX, drawY, drawW, drawH)
            } else {
              ctx.drawImage(img, drawX, drawY, drawW, drawH)
            }
          } else {
            // At the reference width the text scale is 1 (see textScale).
            const s = 1
            const displayFontPx = (el.fontSize ?? 14) * s
            ctx.font = `${displayFontPx * qualityScale}px ${TEXT_FONT_FAMILY}`
            ctx.fillStyle = el.color || DEFAULT_TEXT_COLOR
            ctx.textBaseline = 'top'
            // Match CSS offsets: border-2 (2px) + padding-left (4px, scaled)
            // horizontally; border-2 (2px) + padding-top (2px, scaled) +
            // half-leading (a quarter of the font size, line-height 1.5)
            // vertically — 6px and 7.5px for 14px text at the reference width.
            const dx = 2 + 4 * s
            const dy = 2 + 2 * s + displayFontPx / 4
            ctx.fillText(el.content, x + dx * qualityScale, y + dy * qualityScale)
          }
        }

        // Embed as high-res image on a native-sized PDF page (= high DPI)
        const blob = await new Promise<Blob>((resolve) =>
          canvas.toBlob((b) => resolve(b!), 'image/png')
        )
        const png = await blob.arrayBuffer()
        const pageImage = await outDoc.embedPng(png)
        const page = outDoc.addPage([nativeW, nativeH])
        page.drawImage(pageImage, { x: 0, y: 0, width: nativeW, height: nativeH })
      }

      const pdfBytes = await outDoc.save()
      const blob = new Blob([pdfBytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName.replace(/\.pdf$/i, '') + t('export.fileSuffix') + '.pdf'
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Export failed:', err)
      alert(`${t('export.error')}: ${err instanceof Error ? err.message : err}`)
    } finally {
      setExporting(false)
    }
  }, [pdfData, elements, fileName, t])

  return (
    <button
      onClick={handleExport}
      disabled={exporting}
      className="px-5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
    >
      {exporting ? t('export.exporting') : t('export.button')}
    </button>
  )
}
