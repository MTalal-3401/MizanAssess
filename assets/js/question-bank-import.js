/* Browser-side reader and validator for the MizanAssess Question Bank workbook. */
(function () {
  const requiredSheets = ['Questions', 'Requirements', 'MCQ Options', 'Marking Criteria'];

  function text(value) {
    return String(value ?? '').trim();
  }

  function key(value) {
    return text(value).toUpperCase();
  }

  function number(value) {
    if (value === '' || value == null) return NaN;
    return Number(value);
  }

  function rows(workbook, sheetName) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return [];
    return window.XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true });
  }

  function groupByQuestion(items) {
    const grouped = new Map();
    items.forEach(item => {
      const id = key(item['External Question ID']);
      if (!id) return;
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id).push(item);
    });
    return grouped;
  }

  function normalizeType(value) {
    const normalized = text(value).toLowerCase().replace(/[\s-]+/g, '_');
    return ({ mcq: 'mcq', short: 'short', case_study: 'case_study', casestudy: 'case_study' })[normalized] || '';
  }

  function normalizeDifficulty(value) {
    const normalized = text(value).toLowerCase();
    return ({ basic: 'easy', easy: 'easy', moderate: 'moderate', advanced: 'hard', hard: 'hard' })[normalized] || '';
  }

  function normalizeStatus(value) {
    const normalized = text(value || 'Draft').toLowerCase();
    return ['draft', 'active', 'archived'].includes(normalized) ? normalized : '';
  }

  function truthy(value) {
    return ['true', 'yes', 'y', '1'].includes(text(value).toLowerCase());
  }

  function sha256(buffer) {
    if (!window.crypto?.subtle) throw new Error('Secure file hashing is unavailable in this browser.');
    return window.crypto.subtle.digest('SHA-256', buffer).then(hash =>
      Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
    );
  }

  function catalogMaps(catalog) {
    const subjects = new Map((catalog.subjects || []).map(subject => [key(subject.code), subject]));
    const chapters = new Map((catalog.chapters || []).map(chapter => [key(chapter.code), chapter]));
    return { subjects, chapters };
  }

  const templateFileName = 'MizanAssess-Question-Bank-Import.xlsx';
  const workbookMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const templateColors = {
    green: 'FF145C3B',
    paleGreen: 'FFEAF3EE',
    border: 'FFD8E2DC',
    text: 'FF24312A',
    muted: 'FF647168',
    white: 'FFFFFFFF'
  };

  function registerById(map, item) {
    [item?.id, item?.dbId].forEach(id => {
      if (id !== '' && id != null) map.set(String(id), item);
    });
  }

  function catalogReferenceRows(catalog) {
    const levelsById = new Map();
    const subjectsById = new Map();
    (catalog?.levels || []).filter(level => level.active !== false).forEach(level => registerById(levelsById, level));
    (catalog?.subjects || []).filter(subject => subject.active !== false).forEach(subject => registerById(subjectsById, subject));

    return (catalog?.chapters || [])
      .filter(chapter => chapter.active !== false)
      .map(chapter => {
        const subject = subjectsById.get(String(chapter.subjectId ?? chapter.subject_id));
        const level = subject && levelsById.get(String(subject.levelId ?? subject.academicLevelDbId ?? subject.academic_level_id));
        if (!subject || !level) return null;
        return {
          academicLevel: text(level.code),
          subjectCode: text(subject.code),
          subjectName: text(subject.name),
          chapterCode: text(chapter.code),
          chapterNumber: Number(chapter.position ?? chapter.number ?? 0),
          chapterName: text(chapter.name)
        };
      })
      .filter(Boolean)
      .sort((a, b) =>
        a.academicLevel.localeCompare(b.academicLevel, undefined, { numeric: true }) ||
        a.subjectCode.localeCompare(b.subjectCode, undefined, { numeric: true }) ||
        a.chapterNumber - b.chapterNumber ||
        a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true })
      );
  }

  function styleHeader(row) {
    row.height = 32;
    row.eachCell({ includeEmpty: true }, cell => {
      cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: templateColors.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: templateColors.green } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = { bottom: { style: 'thin', color: { argb: templateColors.green } } };
    });
  }

  function prepareGridSheet(workbook, name, headers, widths, sampleRows = [], rowLimit = 500) {
    const sheet = workbook.addWorksheet(name, {
      views: [{ state: 'frozen', ySplit: 1, activeCell: 'A2' }],
      properties: { defaultRowHeight: 18 }
    });
    sheet.showGridLines = false;
    sheet.addRow(headers);
    sampleRows.forEach(row => sheet.addRow(row));
    while (sheet.rowCount < rowLimit) sheet.addRow(new Array(headers.length).fill(null));
    widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
    styleHeader(sheet.getRow(1));
    for (let rowNumber = 2; rowNumber <= rowLimit; rowNumber += 1) {
      const row = sheet.getRow(rowNumber);
      row.height = 19;
      for (let columnNumber = 1; columnNumber <= headers.length; columnNumber += 1) {
        const cell = row.getCell(columnNumber);
        cell.font = { name: 'Aptos', size: 10, color: { argb: templateColors.text } };
        cell.alignment = { vertical: 'top', wrapText: true };
        cell.border = { bottom: { style: 'hair', color: { argb: templateColors.border } } };
      }
    }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rowLimit, column: headers.length } };
    return sheet;
  }

  function addListValidation(sheet, columnNumber, formula, label, rowLimit = 500) {
    for (let rowNumber = 2; rowNumber <= rowLimit; rowNumber += 1) {
      sheet.getCell(rowNumber, columnNumber).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [formula],
        showErrorMessage: true,
        errorStyle: 'error',
        errorTitle: `Invalid ${label}`,
        error: `Choose a valid ${label.toLowerCase()} from the list.`
      };
    }
  }

  function addInstructionsSheet(workbook, referenceCount) {
    const sheet = workbook.addWorksheet('Instructions', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.showGridLines = false;
    sheet.mergeCells('A1:F1');
    sheet.getCell('A1').value = 'MizanAssess | Question Bank Bulk Import';
    sheet.getCell('A1').font = { name: 'Aptos Display', size: 15, bold: true, color: { argb: templateColors.white } };
    sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: templateColors.green } };
    sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 30;
    sheet.getColumn(1).width = 24;
    sheet.getColumn(2).width = 88;
    for (let column = 3; column <= 6; column += 1) sheet.getColumn(column).width = 4;
    const notes = [
      ['Latest references', `This download contains ${referenceCount} active subject/chapter reference${referenceCount === 1 ? '' : 's'} from the current academic catalogue.`],
      ['Subject & chapter', 'Every question must contain a valid Subject Code and Chapter Code from the Subject Chapters sheet.'],
      ['Renamed items', 'Always use the codes and names shown in this workbook; they reflect teacher changes made before download.'],
      ['Example rows', 'Replace or delete the example question, requirement and marking criterion before upload.'],
      ['Assessment filtering', 'Teachers select one subject and one or more chapters; only matching questions are eligible.'],
      ['Requirements', 'Use a separate row for each sub-requirement; requirement marks must reconcile to Total Marks.'],
      ['MCQ options', 'Use MCQ Options and mark exactly one option TRUE.'],
      ['AI marking', 'Use Marking Criteria for criterion-level assessment instructions.'],
      ['External ID', 'Keep this unique and stable for updates and versioning.'],
      ['Generated', new Date().toLocaleString('en-PK')]
    ];
    notes.forEach((note, index) => {
      const rowNumber = index + 3;
      sheet.mergeCells(`B${rowNumber}:F${rowNumber}`);
      sheet.getCell(rowNumber, 1).value = note[0];
      sheet.getCell(rowNumber, 2).value = note[1];
      sheet.getCell(rowNumber, 1).font = { name: 'Aptos', size: 10, bold: true, color: { argb: templateColors.green } };
      sheet.getCell(rowNumber, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: templateColors.paleGreen } };
      sheet.getCell(rowNumber, 2).font = { name: 'Aptos', size: 10, color: { argb: templateColors.text } };
      sheet.getCell(rowNumber, 2).alignment = { vertical: 'middle', wrapText: true };
      sheet.getRow(rowNumber).height = 24;
    });
    return sheet;
  }

  function addReferenceSheet(workbook, references) {
    const sheet = workbook.addWorksheet('Subject Chapters', { views: [{ state: 'frozen', ySplit: 1, activeCell: 'A2' }] });
    sheet.showGridLines = false;
    const headers = ['Academic Level', 'Subject Code', 'Subject Name', 'Chapter Code', 'Chapter No.', 'Chapter Name'];
    sheet.addTable({
      name: 'SubjectChaptersTable',
      ref: 'A1',
      headerRow: true,
      totalsRow: false,
      style: { theme: 'TableStyleMedium2', showRowStripes: true, showColumnStripes: false },
      columns: headers.map(name => ({ name })),
      rows: references.map(item => [item.academicLevel, item.subjectCode, item.subjectName, item.chapterCode, item.chapterNumber, item.chapterName])
    });
    [14, 14, 34, 18, 12, 44].forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
    styleHeader(sheet.getRow(1));
    for (let rowNumber = 2; rowNumber <= references.length + 1; rowNumber += 1) {
      sheet.getRow(rowNumber).height = 22;
      sheet.getRow(rowNumber).eachCell(cell => {
        cell.font = { name: 'Aptos', size: 10, color: { argb: templateColors.text } };
        cell.alignment = { vertical: 'middle', wrapText: true };
      });
    }
    sheet.getColumn(5).numFmt = '0';
    return sheet;
  }

  function addValidationRulesSheet(workbook) {
    const sheet = workbook.addWorksheet('Validation Rules');
    sheet.showGridLines = false;
    sheet.addRow(['Rule', 'Validation']);
    [
      ['Unique ID', 'External Question ID must be unique.'],
      ['Subject & chapter', 'Subject Code and Chapter Code must exist, be active and match each other.'],
      ['Marks', 'Requirement marks should reconcile to Total Marks for written questions.'],
      ['MCQ', 'Exactly one option must be TRUE.'],
      ['References', 'Requirements and criteria must reference an existing question.'],
      ['Assessment relevance', 'Only questions matching the selected subject and chapter(s) are eligible.']
    ].forEach(row => sheet.addRow(row));
    sheet.getColumn(1).width = 24;
    sheet.getColumn(2).width = 82;
    styleHeader(sheet.getRow(1));
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
      sheet.getRow(rowNumber).height = 24;
      sheet.getCell(rowNumber, 1).font = { name: 'Aptos', size: 10, bold: true, color: { argb: templateColors.green } };
      sheet.getCell(rowNumber, 2).font = { name: 'Aptos', size: 10, color: { argb: templateColors.text } };
      sheet.getCell(rowNumber, 2).alignment = { wrapText: true, vertical: 'middle' };
    }
    return sheet;
  }

  async function buildQuestionBankTemplate(catalog) {
    if (!window.ExcelJS?.Workbook) throw new Error('The Excel template generator did not load. Check the internet connection and try again.');
    const references = catalogReferenceRows(catalog);
    if (!references.length) throw new Error('Create and activate at least one subject with an active chapter before downloading the template.');

    const workbook = new window.ExcelJS.Workbook();
    workbook.creator = 'MizanAssess';
    workbook.company = 'MizanAssess';
    workbook.subject = 'Question Bank Bulk Import';
    workbook.created = new Date();
    workbook.modified = new Date();
    workbook.calcProperties.fullCalcOnLoad = true;
    addInstructionsSheet(workbook, references.length);

    const first = references[0];
    const externalId = `${first.subjectCode.replace(/[^A-Z0-9]+/gi, '')}-MAM-0001`.toUpperCase();
    const questions = prepareGridSheet(workbook, 'Questions',
      ['External Question ID', 'Academic Level', 'Subject Code', 'Subject Name', 'Chapter Code', 'Chapter Name', 'Question Type', 'Title / Internal Name', 'Question Stem', 'Scenario', 'Total Marks', 'Suggested Time (min)', 'Difficulty', 'Source', 'Source Reference', 'Status', 'Tags', 'Suggested Answer', 'AI Examiner Notes'],
      [20, 12, 14, 30, 18, 34, 14, 28, 42, 42, 12, 16, 13, 20, 20, 12, 24, 42, 40],
      [[externalId, first.academicLevel, first.subjectCode, first.subjectName, first.chapterCode, first.chapterName, 'Case Study', 'Example question - replace before upload', 'Replace this example with the question text.', '', 10, 18, 'Moderate', 'MAM Question Bank', 'Original', 'Draft', 'Example', 'Replace with the suggested answer.', 'Replace with examiner guidance.']]
    );
    const referenceEndRow = references.length + 1;
    addListValidation(questions, 2, `'Subject Chapters'!$A$2:$A$${referenceEndRow}`, 'academic level');
    addListValidation(questions, 3, `'Subject Chapters'!$B$2:$B$${referenceEndRow}`, 'subject code');
    addListValidation(questions, 5, `'Subject Chapters'!$D$2:$D$${referenceEndRow}`, 'chapter code');
    addListValidation(questions, 7, '"MCQ,Short,Case Study"', 'question type');
    addListValidation(questions, 13, '"Basic,Moderate,Advanced"', 'difficulty');
    addListValidation(questions, 16, '"Draft,Active,Archived"', 'status');
    questions.getColumn(11).numFmt = '0.00';
    questions.getColumn(12).numFmt = '0';

    const requirements = prepareGridSheet(workbook, 'Requirements',
      ['External Question ID', 'Requirement Code', 'Sequence', 'Requirement Text', 'Marks', 'Suggested Answer'],
      [20, 18, 12, 48, 12, 48],
      [[externalId, 'A', 1, 'Replace with the first requirement.', 10, 'Replace with requirement-level guidance.']]
    );
    requirements.getColumn(3).numFmt = '0';
    requirements.getColumn(5).numFmt = '0.00';

    const options = prepareGridSheet(workbook, 'MCQ Options',
      ['External Question ID', 'Option Code', 'Sequence', 'Option Text', 'Correct', 'Explanation'],
      [20, 16, 12, 48, 12, 44]
    );
    addListValidation(options, 5, '"TRUE,FALSE"', 'correct-answer value');
    options.getColumn(3).numFmt = '0';

    const criteria = prepareGridSheet(workbook, 'Marking Criteria',
      ['External Question ID', 'Requirement Code', 'Criterion ID', 'Sequence', 'Criterion', 'Marks', 'Alternative Accepted Answer', 'Partial Marks Allowed', 'AI Marking Note'],
      [20, 18, 15, 12, 48, 12, 42, 20, 46],
      [[externalId, 'A', 'A1', 1, 'Replace with a marking criterion.', 10, '', 'YES', 'Replace with criterion-level guidance.']]
    );
    addListValidation(criteria, 8, '"YES,NO"', 'partial-marks value');
    criteria.getColumn(4).numFmt = '0';
    criteria.getColumn(6).numFmt = '0.00';

    addReferenceSheet(workbook, references);
    addValidationRulesSheet(workbook);
    return workbook.xlsx.writeBuffer();
  }

  async function downloadQuestionBankTemplate(catalog) {
    const buffer = await buildQuestionBankTemplate(catalog);
    const blob = new Blob([buffer], { type: workbookMimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = templateFileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function buildMarkingGuidance(question, requirementRows, optionRows, criterionRows) {
    const sections = [];
    const examinerNotes = text(question['AI Examiner Notes']);
    const tags = text(question.Tags);
    const sourceReference = text(question['Source Reference']);
    if (examinerNotes) sections.push(`AI examiner notes:\n${examinerNotes}`);
    if (tags) sections.push(`Tags: ${tags}`);
    if (sourceReference) sections.push(`Source reference: ${sourceReference}`);

    const requirementAnswers = requirementRows
      .filter(row => text(row['Suggested Answer']))
      .map(row => `${text(row['Requirement Code']) || '?'}: ${text(row['Suggested Answer'])}`);
    if (requirementAnswers.length) sections.push(`Requirement guidance:\n${requirementAnswers.join('\n')}`);

    const optionExplanations = optionRows
      .filter(row => text(row.Explanation))
      .map(row => `${text(row['Option Code']) || '?'}: ${text(row.Explanation)}`);
    if (optionExplanations.length) sections.push(`Option explanations:\n${optionExplanations.join('\n')}`);

    const criteria = criterionRows
      .sort((a, b) => number(a.Sequence) - number(b.Sequence))
      .map(row => {
        const alternative = text(row['Alternative Accepted Answer']);
        const partial = text(row['Partial Marks Allowed']);
        const note = text(row['AI Marking Note']);
        return [
          `${text(row['Criterion ID']) || '?'} (${text(row.Marks) || '0'} marks): ${text(row.Criterion)}`,
          alternative ? `Alternative: ${alternative}` : '',
          partial ? `Partial marks: ${partial}` : '',
          note ? `AI note: ${note}` : ''
        ].filter(Boolean).join(' | ');
      });
    if (criteria.length) sections.push(`Marking criteria:\n${criteria.join('\n')}`);
    return sections.join('\n\n') || 'Apply the suggested answer and professional judgement consistently.';
  }

  async function parseQuestionBankFile(file, catalog) {
    if (!file) throw new Error('Choose an Excel question-bank file.');
    if (!/\.(xlsx|xls)$/i.test(file.name)) throw new Error('Upload an Excel .xlsx or .xls file.');
    if (file.size > 10 * 1024 * 1024) throw new Error('The workbook must be 10 MB or smaller.');
    if (!window.XLSX) throw new Error('The Excel reader did not load. Check the internet connection and try again.');

    const buffer = await file.arrayBuffer();
    const workbook = window.XLSX.read(buffer, { type: 'array', dense: true });
    const missing = requiredSheets.filter(name => !workbook.SheetNames.includes(name));
    if (missing.length) throw new Error(`Missing worksheet(s): ${missing.join(', ')}.`);

    const questionRows = rows(workbook, 'Questions').filter(row => text(row['External Question ID']));
    if (!questionRows.length) throw new Error('The Questions worksheet contains no question rows.');
    if (questionRows.length > 500) throw new Error('A single import can contain no more than 500 questions.');

    const requirements = groupByQuestion(rows(workbook, 'Requirements'));
    const options = groupByQuestion(rows(workbook, 'MCQ Options'));
    const criteria = groupByQuestion(rows(workbook, 'Marking Criteria'));
    const { subjects, chapters } = catalogMaps(catalog);
    const seen = new Set();
    const errors = [];

    const normalizedRows = questionRows.map((question, index) => {
      const rowNumber = index + 2;
      const externalId = key(question['External Question ID']);
      const subjectCode = key(question['Subject Code']);
      const chapterCode = key(question['Chapter Code']);
      const subject = subjects.get(subjectCode);
      const chapter = chapters.get(chapterCode);
      const type = normalizeType(question['Question Type']);
      const difficulty = normalizeDifficulty(question.Difficulty);
      const status = normalizeStatus(question.Status);
      const marks = number(question['Total Marks']);
      const suggestedMinutes = number(question['Suggested Time (min)']);
      const questionText = text(question['Question Stem']);
      const topic = text(question['Title / Internal Name']) || externalId;
      const requirementRows = (requirements.get(externalId) || []).sort((a, b) => number(a.Sequence) - number(b.Sequence));
      const optionRows = (options.get(externalId) || []).sort((a, b) => number(a.Sequence) - number(b.Sequence));
      const criterionRows = criteria.get(externalId) || [];

      if (seen.has(externalId)) errors.push(`Questions row ${rowNumber}: duplicate External Question ID ${externalId}.`);
      seen.add(externalId);
      if (!subject || subject.active === false) errors.push(`Questions row ${rowNumber}: Subject Code ${subjectCode || '(blank)'} is not active in the database.`);
      if (!chapter || chapter.active === false) errors.push(`Questions row ${rowNumber}: Chapter Code ${chapterCode || '(blank)'} is not active in the database.`);
      if (subject && chapter && String(chapter.subjectId) !== String(subject.id)) errors.push(`Questions row ${rowNumber}: ${chapterCode} does not belong to ${subjectCode}.`);
      if (!type) errors.push(`Questions row ${rowNumber}: Question Type must be MCQ, Short or Case Study.`);
      if (!difficulty) errors.push(`Questions row ${rowNumber}: Difficulty must be Basic/Easy, Moderate or Advanced/Hard.`);
      if (!status) errors.push(`Questions row ${rowNumber}: Status must be Draft, Active or Archived.`);
      if (!questionText) errors.push(`Questions row ${rowNumber}: Question Stem is required.`);
      if (!Number.isFinite(marks) || marks <= 0) errors.push(`Questions row ${rowNumber}: Total Marks must be greater than zero.`);
      if (!Number.isInteger(suggestedMinutes) || suggestedMinutes <= 0 || suggestedMinutes > 240) errors.push(`Questions row ${rowNumber}: Suggested Time must be a whole number from 1 to 240.`);

      const normalizedRequirements = requirementRows.map((row, requirementIndex) => ({
        label: text(row['Requirement Code']) || String.fromCharCode(65 + requirementIndex),
        position: Number.isInteger(number(row.Sequence)) ? number(row.Sequence) : requirementIndex + 1,
        text: text(row['Requirement Text']),
        marks: number(row.Marks)
      }));
      normalizedRequirements.forEach(requirement => {
        if (!requirement.text || !Number.isFinite(requirement.marks) || requirement.marks <= 0) {
          errors.push(`Requirements for ${externalId}: every row needs text and marks greater than zero.`);
        }
      });
      if (type !== 'mcq' && normalizedRequirements.length) {
        const requirementMarks = normalizedRequirements.reduce((total, item) => total + item.marks, 0);
        if (Number.isFinite(marks) && Math.abs(requirementMarks - marks) > 0.001) {
          errors.push(`Requirements for ${externalId}: ${requirementMarks} marks do not reconcile to Total Marks ${marks}.`);
        }
      }

      const normalizedOptions = optionRows.map(row => text(row['Option Text']));
      const correctIndexes = optionRows.map((row, optionIndex) => truthy(row.Correct) ? optionIndex : -1).filter(value => value >= 0);
      if (type === 'mcq') {
        if (normalizedOptions.length < 2 || normalizedOptions.length > 4 || normalizedOptions.some(value => !value)) {
          errors.push(`MCQ Options for ${externalId}: provide between two and four non-blank options.`);
        }
        if (correctIndexes.length !== 1) errors.push(`MCQ Options for ${externalId}: mark exactly one option TRUE.`);
      }

      const source = [text(question.Source), text(question['Source Reference'])].filter(Boolean).join(' — ');
      return {
        externalId,
        subjectCode,
        chapterCode,
        topic,
        type,
        question: questionText,
        scenario: text(question.Scenario),
        difficulty,
        marks,
        suggestedMinutes,
        source,
        status,
        options: type === 'mcq' ? normalizedOptions : [],
        correctOption: type === 'mcq' ? (correctIndexes[0] ?? -1) : null,
        requirements: normalizedRequirements,
        suggestedAnswer: text(question['Suggested Answer']) || 'Refer to the detailed marking guidance.',
        markingGuidance: buildMarkingGuidance(question, requirementRows, optionRows, criterionRows)
      };
    });

    if (errors.length) {
      const error = new Error(`The workbook has ${errors.length} validation issue${errors.length === 1 ? '' : 's'}.`);
      error.details = errors;
      throw error;
    }

    return {
      fileName: file.name,
      fileSha256: await sha256(buffer),
      rows: normalizedRows,
      counts: {
        questions: normalizedRows.length,
        mcqs: normalizedRows.filter(row => row.type === 'mcq').length,
        written: normalizedRows.filter(row => row.type !== 'mcq').length,
        requirements: normalizedRows.reduce((total, row) => total + row.requirements.length, 0)
      }
    };
  }

  window.MAM_IMPORT = { parseQuestionBankFile, buildQuestionBankTemplate, downloadQuestionBankTemplate, catalogReferenceRows };
})();
