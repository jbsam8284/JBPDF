/* JB PDF real-life examples. Every sample file is invented (Sample Institute of Science and Technology and the people in it). */
(function (root) {
  'use strict';
  var EXAMPLES = [
    {
      id: 'application', mark: '⧉', title: 'Job or admission application file',
      blurb: 'Join an application form, certificates and mark lists into one PDF, with “Page 1 of 7” on every page.',
      files: ['application-form.pdf', 'sslc-certificate.pdf', 'plus-two-mark-list.pdf', 'degree-and-pg-mark-lists.pdf', 'experience-certificate.pdf'],
      step: 'files',
      settings: { numbers: { on: true, format: 'pageof', pos: 'br', start: 1, first: 1, box: true }, watermark: { on: false }, save: { mode: 'one', which: 'all', name: 'Anjali Menon application' } },
      hints: {
        files: 'Five files: the form, then certificates and mark lists, two of them scanned. Use ↑ and ↓ to put them in the order the office asks for.',
        pages: 'All seven pages in one file. Turn or remove any page here.',
        stamp: 'Page numbers are on: “Page 1 of 7” at the bottom right, on a white patch so they show on scanned pages.',
        save: 'Save it as one PDF, ready to attach to an online form or an email.'
      }
    },
    {
      id: 'answers', mark: '✂', title: 'Answer scripts, one file per student',
      blurb: 'Split a scanned bundle of 24 pages into six files, one per student, named by register number.',
      files: ['answer-scripts-bundle.pdf'],
      step: 'pages',
      settings: { numbers: { on: false }, watermark: { on: false }, save: { mode: 'split', splitMode: 'every', every: 4,
        names: 'SIST24EN001 Aditya R\nSIST24EN002 Fathima S\nSIST24EN003 Gokul Krishnan\nSIST24EN004 Meera Joseph\nSIST24EN005 Nikhil Thomas\nSIST24EN006 Sneha P', name: 'Answer scripts' } },
      hints: {
        files: 'One scanned bundle: six students, four pages each.',
        pages: 'Page 10 went through the scanner sideways. Select it and turn it, then go to Save.',
        stamp: 'Nothing to add here for answer scripts. Go on to Save.',
        save: 'The bundle is split every 4 pages, and each file is named from the list of register numbers.'
      }
    },
    {
      id: 'circular', mark: '©', title: 'College circular marked COPY',
      blurb: 'Put a light “COPY” across a circular before it goes to class groups, so nobody passes it off as the signed one.',
      files: ['college-circular.pdf'],
      step: 'stamp',
      settings: { watermark: { on: true, text: 'COPY', size: 60, angle: 45, opacity: 18, color: 'red', place: 'center', pages: 'all' }, numbers: { on: false }, save: { mode: 'one', which: 'all', name: 'Circular 118 copy' } },
      hints: {
        files: 'The circular about the Christmas vacation.',
        pages: 'One page. Go on to Watermark and numbers.',
        stamp: 'The watermark is on: “COPY” in light red across the page. Try DRAFT, or your institution’s name.',
        save: 'Save it, or share it straight to a class group from a phone.'
      }
    },
    {
      id: 'report', mark: '#', title: 'Project report page numbers',
      blurb: 'Number a 13-page project report from Chapter 1, leaving the cover, certificate and contents unnumbered.',
      files: ['project-report.pdf'], preview: 5,
      step: 'stamp',
      settings: { numbers: { on: true, format: 'n', style: 'arabic', pos: 'bc', start: 5, first: 1, size: 11, box: false }, watermark: { on: false }, save: { mode: 'one', which: 'all', name: 'Project report numbered' } },
      hints: {
        files: 'A project report: cover, certificate, acknowledgement, contents, then five chapters and references.',
        pages: 'Chapter 1 starts on page 5.',
        stamp: 'Numbers start on page 5 with 1, at the bottom centre, so they match the contents page. Pick a page below to check.',
        save: 'Save the numbered report.'
      }
    },
    {
      id: 'photos', mark: '▣', title: 'Phone photos to one PDF',
      blurb: 'Turn four phone photos of a fee receipt and forms into one A4 PDF, with the paper made whiter.',
      files: ['photo-receipt.jpg', 'photo-hostel.jpg', 'photo-buspass.jpg', 'photo-library.jpg'],
      step: 'files',
      settings: { imageLayout: { size: 'a4', margin: 5, orient: 'portrait', quality: 'sharp', brighten: true }, numbers: { on: false }, watermark: { on: false }, save: { mode: 'one', which: 'all', name: 'Meera Joseph documents' } },
      hints: {
        files: 'Four photos taken on a table. One was taken with the phone on its side; JB PDF reads the phone’s note and stands it up. “Make paper whiter” is on.',
        pages: 'Each photo is one A4 page. Change the order or turn a page here.',
        stamp: 'Add page numbers or a watermark if the office asks for them.',
        save: 'Save the photos as one PDF.'
      }
    }
  ];
  root.PSExamples = EXAMPLES;
})(window);
