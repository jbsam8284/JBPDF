# JB PDF

Every office and department handles the same PDF chores: join an application form with its mark lists and certificates, split a scanned bundle of answer scripts into one file per student, stamp COPY on a circular, number a project report from Chapter 1, or turn a few phone photos of papers into one clean PDF. JB PDF does all of these in the browser. Files are opened and saved on the device: nothing is uploaded, there is no server, no database and no sign-in, and after the first visit it works with no internet at all.

## What it does

- Files: add PDFs and photos (JPG, PNG, WebP, and HEIC on iPhone) by button or by dropping them on the page. Every page goes into one list, in the order the files were added; files can be moved up or down or removed. Up to 300 MB a file and 3,000 pages at a time.
- Merge: everything in the list becomes one PDF.
- Pages: thumbnails of every page. Drag pages into order on a computer, or use the arrow buttons on a phone. Turn a page a quarter at a time, remove it, copy it, add a blank page, reverse the order, or tap a page to see it bigger. Tick pages, or type their numbers (such as 1-3, 8, 10-12), to turn, move, copy, remove or save them together. Undo (also Ctrl+Z) for every change.
- Extract: "Save these pages" makes a PDF of only the ticked pages.
- Split: every N pages, by page ranges (one file per range, such as 1-4; 5-9), or one file per page. Files can be named one per line from a list (for example register numbers and names); otherwise they are numbered. Several files come as one .zip and also one by one.
- Watermark: any text (COPY, DRAFT, CONFIDENTIAL and others are one tap), colour, size, angle, how strongly it shows, top, middle or bottom, on all pages, the first page, or chosen pages.
- Page numbers: 1, Page 1, Page 1 of 10, 1 / 10, - 1 -, or your own wording (such as "Annexure {n}"); Arabic or Roman numerals; six positions; start on a later page and from any number; size, margin, and an optional white patch behind the number. When a file is split, the numbers restart in each file.
- A live preview of any page shows the watermark and numbers before saving.
- Photos to PDF: each photo becomes one page, A4, Letter, Legal or the photo's own shape, with a margin. Photos taken with the phone on its side are stood up from the phone's own note in the photo. "Make paper whiter" lifts the grey of a photographed sheet. Sharp (up to 2,400 pixels) or smaller files (up to 1,600 pixels).
- Pages as pictures: every page saved as PNG or JPG at 72 to 300 dpi, in a .zip.
- Save, share (on phones that allow it) or open the result. Settings are kept on the device; the files themselves are kept only while the page is open.
- Installs as an app on phones and computers and works offline. Light and dark themes.

## Real-life examples

Each opens invented sample files and sets everything up, with a short note on every step.

1. Job application file: an application form, SSLC certificate, Plus Two mark list, degree and PG mark lists and an experience certificate joined into one PDF of 7 pages, numbered "Page 1 of 7" with a white patch behind the numbers.
2. Answer scripts, one file per student: a 24-page scanned bundle (one page scanned sideways) split every 4 pages into six files named by register number and name.
3. College circular stamped COPY: a red COPY across the middle at 45 degrees, light enough to read through.
4. Project report page numbers: a 13-page report numbered from Chapter 1 (page 5) as 1, at the bottom centre, so the numbers match its contents page; the cover, certificate, acknowledgement and contents stay unnumbered.
5. Phone photos to one PDF: four photos of a receipt and forms, one taken with the phone on its side, made into four A4 pages with whiter paper.

All the samples come from an invented college, Sample Institute of Science and Technology, and invented people. Every sample page says so.

## What JB PDF does not do

It does not open PDFs locked with a password, add or remove passwords, compress PDFs, black out (redact) text, edit the text on a page, fill in PDF forms or read text from scans. Watermarks and custom page wording use the plain Latin letters of the standard PDF fonts; text in Malayalam, Hindi or other scripts cannot be stamped (JB PDF names the letters it cannot use and does not save until they are changed). Pages of any language are kept as they are.

## Files

- `index.html` the page
- `js/engine.js` reading and building PDFs: merging, turning, splitting plans, page ranges, watermark, page numbers, photo pages, file names (no page code; can be tested on its own with Node and pdf-lib)
- `js/zip.js` making .zip files
- `js/templates.js` the five real-life examples
- `js/app.js` screens, thumbnails, preview, saving
- `css/app.css` the styles
- `lib/` pdf-lib and pdf.js, with their licences, and the standard fonts pdf.js uses to show pages
- `samples/` the invented files used by the examples
- `sw.js` offline support; `manifest.webmanifest` and `icons/` for installing

## Putting it on GitHub Pages

1. Create a repository and upload everything in this folder, keeping the folders as they are. Include the empty `.nojekyll` file.
2. In the repository's Settings, open Pages, choose "Deploy from a branch", pick the main branch and the root folder, and save.
3. After a minute the app is live at `https://<your-user-name>.github.io/<repository-name>/`.

It also works from a sub-folder of an existing site. It must be opened from a web address (http or https), not by double-clicking `index.html`, because browsers do not let a page opened from a file load the PDF reader it needs. To try it on a computer first, run `python3 -m http.server` in this folder and open `http://localhost:8000/`.

## After changing any file

Open `sw.js` and change `VERSION` (for example from `v1` to `v2`). Installed copies then pick up the new files the next time they open with internet.

## Methods

- Pages are copied from the original PDFs as they are (text stays text and can still be searched and copied); nothing is printed again as a picture, except in "Pages as pictures".
- Turning sets each page's rotation; the watermark and page numbers are drawn so that they stand upright on the page as it is seen, whatever its rotation. The original page content is wrapped before stamping, so a page's own settings cannot shift the stamp.
- Watermark size is the share of the page that the text reaches across along its angle; the text is centred on the chosen point.
- Page numbers: the number on a page is (first number) + (its place among the numbered pages) − 1; "of 10" counts the numbered pages. Roman numerals up to 3,999.
- Page ranges: commas, semicolons or new lines between ranges; 3- means page 3 to the end, and 5-2 is read as 2-5. A range that is not understood or goes past the last page is shown, and nothing is saved until it is fixed.
- Photos: read with the phone's orientation note applied, shrunk to the chosen size, saved as JPEG (quality 0.86, or 0.72 for smaller files) and placed in the middle of the page inside the margin. "Make paper whiter" stretches the levels so that the brightest 3% become white and the darkest 35% keep their shade, with a slight lift of the middle tones.
- Thumbnails, the viewer, the preview and "Pages as pictures" are drawn with pdf.js.
- Zip files are stored without compression (PDFs and pictures are already compressed).

## Made with

- [pdf-lib](https://pdf-lib.js.org/) 1.17.1, MIT licence (`lib/LICENSE-pdf-lib.txt`), for reading and writing PDFs.
- [pdf.js](https://mozilla.github.io/pdf.js/) 4.10.38 (legacy build), Apache License 2.0 (`lib/LICENSE-pdfjs.txt`), for showing pages. Its standard fonts in `lib/standard_fonts/` carry their own licences (`LICENSE_FOXIT`, `LICENSE_LIBERATION`). The character maps for Chinese, Japanese and Korean PDFs that use older font encodings are not included, to keep the app small; such pages may show blank thumbnails but are still copied correctly.

Both are bundled in `lib/`, so the app loads nothing from other websites.

JB PDF changes only the copy it saves; the original files are never changed.
