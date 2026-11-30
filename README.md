# Easy-pdfSign

A simple, free and open source web app to sign PDF documents. Everything runs locally in your browser — no file is ever sent to a server.

**[Try it online](https://easy-pdfsign.webredirect.org)** · **[Website](https://graphicscomputing.fr/soft/easy-pdfsign/)**

## Features

- **Drag & drop** your PDF and signature image — drop the image directly onto the PDF page for precise placement
- **Automatic signature placement** — the app analyzes your document and suggests the best spot
- **100% local & private** — no server upload, no account, no tracking
- **Draw on the PDF** — annotate or initial directly on the document
- **Add text fields** — date, name, location, free text, checkboxes
- **Mask or highlight areas** — trace a white rectangle to hide something, or a highlight (yellow by default, any colour) that keeps the text readable, on screen and in the exported PDF
- **Font size & color** adjustable per element
- **Move, resize, edit** any element freely
- **Layer order** — the "Added elements" list shows the layers of each page, topmost first: drag a row by its handle (mouse or touch), or use its arrows (Shift+click for all the way); Cmd/Ctrl+[ and Cmd/Ctrl+] act on the selected element; clicking a row selects it, even when hidden under others
- **Copy/paste elements** — Cmd/Ctrl+C then Cmd/Ctrl+V, each paste offset from the last
- **One-click export** of the signed PDF in high quality
- **Multi-page** support with auto-scroll to the added element's page
- **Undo / redo** — every change to the added elements (add, delete, move, resize, colour, order) can be undone with Cmd/Ctrl+Z or the header arrows, and redone with Cmd/Ctrl+Shift+Z; a deletion also shows an "Undo" toast for a few seconds
- **Keyboard shortcuts** — Delete, Escape, Ctrl+wheel zoom, Cmd+C/V, Cmd+Z / Cmd+Shift+Z, Cmd+[ / Cmd+]
- **Signature remembered** locally between sessions
- **EN/FR** bilingual interface

## Getting started

```bash
npm install
npm run dev
```

The app is available at `http://localhost:5173`.

## Deployment

```bash
# Generic deploy (set your own server)
DEPLOY_SERVER=user@host ./scripts/deploy.sh

# Install nginx config on a fresh server
ssh root@<server> 'bash -s' < scripts/install.sh
```

## Tech stack

- React 19 + TypeScript
- Vite
- Tailwind CSS 4
- react-pdf (PDF rendering)
- pdf-lib (signed PDF export)

## License

Open source — [MIT](LICENSE)
