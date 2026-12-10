/** Reads the plain text out of a .txt, .md, .docx or .pdf file, in the browser. */
export async function readFileText(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx')) return (await import('../docxEngine')).readDocxText(file);
  if (name.endsWith('.pdf')) return (await import('../pdfImport')).readPdfText(file);
  if (/\.(txt|md|markdown|text)$/.test(name) || file.type.startsWith('text/')) return file.text();
  throw new Error('Choose a Word (.docx), PDF or plain text file.');
}
