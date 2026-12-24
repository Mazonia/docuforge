# DocuForge Studio

Fill one Word or PDF template for a whole list of people. The letterhead, margins, fonts and page breaks stay exactly where the template put them.

[Open the online version](https://mazonia.github.io/docuforge/) · [How it works](https://mazonia.github.io/docuforge/story.html) · [Report a problem](https://github.com/Mazonia/docuforge/issues)

![DocuForge Studio](.github/readme/screenshot.webp)

## Who it is for

Offices that send the same document to many people with small changes: offer letters, certificates, contracts, quotes, invitations. Instead of a mail merge that shifts the layout, you mark the fields once and generate every copy.

## What it does

- Finds every `[Field]` in a `.docx`, including tables, headers and footers, and turns the list into a form.
- Imports a PDF letterhead or certificate: the artwork stays as the page background and the text becomes editable.
- Writes into the blank space of a letterhead with the template's own font and spacing.
- Lets you drag a reference number, date or address block to an exact spot on the page.
- Takes a list of people from a pasted spreadsheet or a CSV file and makes one document per row, downloaded as a single `.zip`.
- Formats money and dates (`currency:GHS`, `words`, `date:long`), includes or removes optional clauses, and warns when a document runs past its page limit.
- Adds a drawn or uploaded signature or stamp where `[Signature]` appears.
- Includes a writing studio with an on-device AI-text detector and a plain-language rewriter. Nothing is uploaded. Details and accuracy figures are in [tools/ai-detector](tools/ai-detector/README.md).

## Two ways to use it

| | Online version | Local app |
|---|---|---|
| Install | None, open the link | Python on Windows |
| Word (`.docx`) output | Yes | Yes |
| PDF output and print-accurate preview | No | Yes, through Microsoft Word |
| Send by email | No | Yes, through your own mail server |
| Where your files go | Stay in the browser | Stay on your computer |

## Run the local app

Requirements: Windows 10 or 11, Python 3.10 or newer, and Microsoft Word if you want PDF output. Without Word everything else still works.

1. Get the code and install the Python packages.

   ```powershell
   git clone https://github.com/Mazonia/docuforge.git
   cd docuforge
   python -m pip install -r requirements.txt
   ```

2. Start it. The browser opens at http://127.0.0.1:8000.

   ```powershell
   python run.py
   ```

   On Windows you can also double-click `start.bat`.

The built interface is already in `backend/static`, so Node.js is only needed if you change the frontend.

## Work on the frontend

Requirements: Node.js 18 or newer.

```bash
cd frontend
npm install
npm run dev      # development server with hot reload
npm run build    # writes the production build to backend/static
```

To update the online version, copy the build into `docs/` (`docs/.nojekyll` must stay). GitHub Actions publishes `docs/` to GitHub Pages on every push to `main`.

## Tests

```bash
python -m pytest
```

The tests cover path and upload checks, field scanning, writing into templates, PDF import and the placed fields.

## Project layout

```
backend/            FastAPI server, Word engine (processor.py), PDF import
frontend/src/       React interface; docxEngine.js is the in-browser copy of the Word engine
frontend/src/aiText Writing studio: detector features, model and rewriter
tools/ai-detector/  Training and evaluation for the detector
docs/               Published online version
tests/              Pytest suite
run.py, start.bat   Local launcher
```

`processor.py` and `docxEngine.js` do the same job in two languages. A change to one should be made in the other.

## Privacy and security

- Files are processed on your computer or in your browser. There is no account, no tracking and no cloud AI.
- Uploads are limited to `.docx` and `.pdf` up to 50 MB, and file paths are checked so a request cannot read outside the app's folders.
- The email password is not saved. You type it again in each session.

## Licence

MIT. See [LICENSE](LICENSE).
