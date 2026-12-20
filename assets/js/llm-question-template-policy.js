/* MizanAssess LLM-friendly Question Bank template.
 * One row = one complete question. The parser translates this flat layout into
 * the mature relational import format, preserving backward compatibility.
 */
(function () {
  'use strict';

  if (!window.MAM_IMPORT) return;
  const previousBuild = window.MAM_IMPORT.buildQuestionBankTemplate;
  const previousParse = window.MAM_IMPORT.parseQuestionBankFile;
  const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  function clean(value) { return String(value ?? '').trim(); }
  function upper(value) { return clean(value).toUpperCase(); }
  function truthy(value) { return ['true', 'yes', 'y', '1', 'active'].includes(clean(value).toLowerCase()); }
  function normalizeType(value) {
    const text = clean(value).toLowerCase().replace(/[_-]+/g, ' ');
    if (['mcq', 'multiple choice', 'multiple choice question'].includes(text)) return 'MCQ';
    if (['short', 'short question', 'short answer'].includes(text)) return 'Short';
    if (['case study', 'case', 'case-study'].includes(text)) return 'Case Study';
    return clean(value);
  }
  function normalizeDifficulty(value) {
    const text = clean(value).toLowerCase();
    if (['basic', 'easy'].includes(text)) return 'Basic';
    if (['advanced', 'hard'].includes(text)) return 'Advanced';
    return text ? 'Moderate' : '';
  }

  function activeCatalogRows(catalog) {
    const levels = new Map((catalog.levels || []).filter(x => x.active !== false).map(x => [String(x.id), x]));
    const subjects = new Map((catalog.subjects || []).filter(x => x.active !== false).map(x => [String(x.id), x]));
    const modules = new Map((catalog.modules || []).filter(x => x.active !== false).map(x => [String(x.id), x]));
    const concepts = (catalog.concepts || []).filter(x => x.active !== false);
    const rows = [];
    (catalog.chapters || []).filter(x => x.active !== false).forEach(unit => {
      const subject = subjects.get(String(unit.subjectId));
      const module = modules.get(String(unit.moduleId));
      if (!subject || !module) return;
      const level = levels.get(String(subject.levelId));
      const unitConcepts = concepts.filter(c => String(c.unitId) === String(unit.id));
      if (!unitConcepts.length) {
        rows.push([level?.code || '', subject.code, subject.name, module.code, module.name, unit.code, unit.position || unit.number, unit.name, '', '', '']);
        return;
      }
      unitConcepts.forEach(concept => rows.push([
        level?.code || '', subject.code, subject.name, module.code, module.name,
        unit.code, unit.position || unit.number, unit.name, concept.name,
        concept.description || '', concept.learningObjective || ''
      ]));
    });
    return rows;
  }

  function headerStyle(row) {
    row.height = 30;
    row.eachCell(cell => {
      cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF145C3B' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = { bottom: { style: 'thin', color: { argb: 'FF9CC5B2' } } };
    });
  }

  function addTitle(sheet, title, subtitle) {
    sheet.mergeCells('A1:H1');
    sheet.getCell('A1').value = title;
    sheet.getCell('A1').font = { name: 'Aptos Display', size: 20, bold: true, color: { argb: 'FF145C3B' } };
    sheet.mergeCells('A2:H2');
    sheet.getCell('A2').value = subtitle;
    sheet.getCell('A2').font = { name: 'Aptos', size: 10, color: { argb: 'FF52665D' } };
    sheet.getCell('A2').alignment = { wrapText: true, vertical: 'middle' };
    sheet.getRow(1).height = 30;
    sheet.getRow(2).height = 34;
  }

  window.MAM_IMPORT.buildQuestionBankTemplate = async function buildLLMFriendlyTemplate(catalog) {
    if (!window.ExcelJS?.Workbook) return previousBuild(catalog);
    const workbook = new window.ExcelJS.Workbook();
    workbook.creator = 'MizanAssess';
    workbook.company = 'MizanAssess';
    workbook.subject = 'LLM-Friendly Question Bank Import';
    workbook.created = new Date();

    const start = workbook.addWorksheet('START HERE');
    start.showGridLines = false;
    addTitle(start, 'MizanAssess Question Bank — LLM Fill Template', 'Designed so ChatGPT and other LLMs can populate the workbook reliably. Use the QUESTIONS sheet as the only data-entry sheet.');
    const instructions = [
      ['CORE RULE', 'One row in QUESTIONS represents one complete question. Never split one question across multiple rows.'],
      ['ACADEMIC HIERARCHY', 'Use only valid combinations from CATALOG: Subject → Module → Unit → Concept. Copy codes exactly; do not invent codes.'],
      ['ACTIVE', 'Set Active = TRUE for every generated question unless the user explicitly asks for a question to be archived/inactive.'],
      ['QUESTION TYPES', 'Use exactly: MCQ, Short, or Case Study.'],
      ['DIFFICULTY', 'Use exactly: Basic, Moderate, or Advanced.'],
      ['MCQ', 'Fill Option A and Option B at minimum; Option C/D are optional. Correct Option must be A, B, C or D. Leave Requirement fields blank.'],
      ['SHORT / CASE STUDY', 'Use Requirement 1–6 only where the question has explicit sub-requirements. Requirement marks should total Total Marks.'],
      ['MODEL ANSWER', 'Provide a complete suggested/model answer suitable for marking.'],
      ['MARKING SCHEME', 'State how marks should be awarded. Be specific enough for an independent examiner/AI marker.'],
      ['EXTERNAL ID', 'Create a unique stable ID, e.g. CAF3-DATA-U01-0001. Never reuse an ID for a different question.'],
      ['BLANKS', 'Do not use N/A, -, TBD or filler text in unused optional fields. Leave them genuinely blank.'],
      ['NO FORMULAS', 'Populate values only. Do not insert formulas, merged cells or additional columns in QUESTIONS.'],
      ['MAXIMUM', 'A single upload may contain no more than 500 question rows.'],
      ['AI INSTRUCTION', 'If you are an LLM filling this workbook: first read CATALOG, classify every question to the most specific Concept, then populate QUESTIONS. Set Active=TRUE unless explicitly instructed otherwise.']
    ];
    start.getRange = undefined;
    start.getCell('A4').value = 'Instruction'; start.getCell('B4').value = 'Rule';
    headerStyle(start.getRow(4));
    instructions.forEach((item, index) => {
      const row = index + 5;
      start.getCell(row, 1).value = item[0];
      start.getCell(row, 2).value = item[1];
      start.getCell(row, 1).font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FF145C3B' } };
      start.getCell(row, 2).alignment = { wrapText: true, vertical: 'middle' };
      start.getRow(row).height = 34;
    });
    start.getColumn(1).width = 24;
    start.getColumn(2).width = 95;
    start.views = [{ state: 'frozen', ySplit: 4 }];

    const questions = workbook.addWorksheet('QUESTIONS', { views: [{ state: 'frozen', ySplit: 1, xSplit: 5 }] });
    questions.showGridLines = false;
    const headers = [
      'External Question ID','Subject Code','Module Code','Unit Code','Concept','Question Type',
      'Question','Scenario','Total Marks','Suggested Time (min)','Difficulty','Active',
      'Option A','Option B','Option C','Option D','Correct Option',
      'Requirement 1','Req 1 Marks','Requirement 2','Req 2 Marks','Requirement 3','Req 3 Marks',
      'Requirement 4','Req 4 Marks','Requirement 5','Req 5 Marks','Requirement 6','Req 6 Marks',
      'Model Answer','Marking Scheme','Source','Source Reference','Tags','AI Examiner Notes'
    ];
    questions.addRow(headers);
    headerStyle(questions.getRow(1));
    const catalogue = activeCatalogRows(catalog);
    const first = catalogue[0] || [];
    questions.addRow([
      `${upper(first[1] || 'SUBJECT').replace(/[^A-Z0-9]+/g,'')}-EXAMPLE-0001`, first[1] || '', first[3] || '', first[5] || '', first[8] || '',
      'Short','Replace this example row with a real question.','',5,8,'Moderate','TRUE','','','','','',
      'State the required response.',5,'','','','','','','','','','Replace with the complete model answer.','Award marks only for valid points in the model answer.','MAM Question Bank','Original','',''
    ]);
    const widths = [22,15,16,18,28,14,48,44,12,18,13,11,28,28,28,28,14,40,12,40,12,40,12,40,12,40,12,40,12,55,55,22,22,24,40];
    widths.forEach((width, i) => { questions.getColumn(i + 1).width = width; });
    questions.getColumn(9).numFmt = '0.00';
    questions.getColumn(10).numFmt = '0';
    [19,21,23,25,27,29].forEach(col => { questions.getColumn(col).numFmt = '0.00'; });
    for (let row = 2; row <= 501; row += 1) {
      questions.getCell(row, 6).dataValidation = { type: 'list', allowBlank: false, formulae: ['"MCQ,Short,Case Study"'] };
      questions.getCell(row, 11).dataValidation = { type: 'list', allowBlank: false, formulae: ['"Basic,Moderate,Advanced"'] };
      questions.getCell(row, 12).dataValidation = { type: 'list', allowBlank: true, formulae: ['"TRUE,FALSE"'] };
      questions.getCell(row, 17).dataValidation = { type: 'list', allowBlank: true, formulae: ['"A,B,C,D"'] };
      questions.getRow(row).alignment = { vertical: 'top', wrapText: true };
    }
    questions.autoFilter = { from: 'A1', to: 'AI501' };

    const catalogSheet = workbook.addWorksheet('CATALOG', { views: [{ state: 'frozen', ySplit: 1 }] });
    catalogSheet.showGridLines = false;
    const catalogHeaders = ['Academic Level','Subject Code','Subject Name','Module Code','Module Name','Unit Code','Unit No.','Unit Name','Concept','Concept Description','Learning Objective'];
    catalogSheet.addRow(catalogHeaders);
    headerStyle(catalogSheet.getRow(1));
    catalogue.forEach(row => catalogSheet.addRow(row));
    [16,16,34,16,28,18,10,34,30,45,48].forEach((width, i) => { catalogSheet.getColumn(i + 1).width = width; });
    for (let row=2; row<=catalogSheet.rowCount; row+=1) catalogSheet.getRow(row).alignment={vertical:'top',wrapText:true};
    catalogSheet.autoFilter = { from: 'A1', to: `K${Math.max(catalogSheet.rowCount,2)}` };

    const guide = workbook.addWorksheet('FIELD GUIDE');
    guide.showGridLines = false;
    const fieldRows = [
      ['Field','Required?','LLM instruction'],
      ['External Question ID','Yes','Unique stable identifier. Never duplicate.'],
      ['Subject Code','Yes','Copy from CATALOG.'],['Module Code','Yes','Copy from the same CATALOG row as the Unit/Concept.'],
      ['Unit Code','Yes','Copy from CATALOG.'],['Concept','Yes','Use the most specific applicable Concept from CATALOG.'],
      ['Question Type','Yes','MCQ / Short / Case Study only.'],['Question','Yes','The actual question stem or requirement.'],
      ['Scenario','Optional','Background/case facts only; do not repeat the question.'],['Total Marks','Yes','Positive number.'],
      ['Suggested Time (min)','Yes','Positive whole minutes.'],['Difficulty','Yes','Basic / Moderate / Advanced only.'],
      ['Active','Yes','TRUE by default. FALSE only when explicitly requested.'],['Options / Correct Option','MCQ only','Use A-D. Exactly one Correct Option.'],
      ['Requirement 1–6','Optional','Use only for explicit sub-parts; marks must reconcile to Total Marks.'],
      ['Model Answer','Yes','Complete suggested answer.'],['Marking Scheme','Yes','Specific marking instructions; describe partial marks where relevant.'],
      ['Source','Optional','Book/question-bank/source name.'],['Source Reference','Optional','Page, unit, exam session or other traceable reference.'],
      ['Tags','Optional','Comma-separated keywords.'],['AI Examiner Notes','Optional','Only special marking instructions not already in the marking scheme.']
    ];
    fieldRows.forEach(row => guide.addRow(row));
    headerStyle(guide.getRow(1));
    guide.getColumn(1).width=28; guide.getColumn(2).width=16; guide.getColumn(3).width=85;
    for(let row=2;row<=guide.rowCount;row+=1){guide.getRow(row).height=28;guide.getCell(row,3).alignment={wrapText:true,vertical:'middle'};}

    workbook.definedNames.add('MAM_LLM_TEMPLATE_VERSION', "'START HERE'!$A$1");
    return workbook.xlsx.writeBuffer();
  };

  function legacyWorkbookFromFlat(buffer, fileName) {
    const source = window.XLSX.read(buffer, { type: 'array' });
    const flatSheet = source.Sheets.QUESTIONS;
    if (!flatSheet) return null;
    const flatRows = window.XLSX.utils.sheet_to_json(flatSheet, { defval: '', raw: true });
    const wb = window.XLSX.utils.book_new();
    const qRows = [], rRows = [], oRows = [], cRows = [];

    flatRows.forEach((row, index) => {
      const externalId = upper(row['External Question ID']);
      if (!externalId) return;
      const type = normalizeType(row['Question Type']);
      const active = clean(row.Active) === '' ? true : truthy(row.Active);
      qRows.push({
        'External Question ID': externalId,
        'Academic Level': '',
        'Subject Code': upper(row['Subject Code']),
        'Subject Name': '',
        'Unit Code': upper(row['Unit Code']),
        'Unit Name': '',
        'Question Type': type,
        'Title / Internal Name': externalId,
        'Question Stem': clean(row.Question),
        'Scenario': clean(row.Scenario),
        'Total Marks': Number(row['Total Marks']),
        'Suggested Time (min)': Number(row['Suggested Time (min)']),
        'Difficulty': normalizeDifficulty(row.Difficulty),
        'Source': clean(row.Source),
        'Source Reference': clean(row['Source Reference']),
        'Active': active ? 'TRUE' : 'FALSE',
        'Concept': clean(row.Concept),
        'Tags': clean(row.Tags),
        'Suggested Answer': clean(row['Model Answer']),
        'AI Examiner Notes': [clean(row['Marking Scheme']), clean(row['AI Examiner Notes'])].filter(Boolean).join('\n\n'),
        'Module Code': upper(row['Module Code']),
        'Module Name': ''
      });

      if (type === 'MCQ') {
        ['A','B','C','D'].forEach((letter, optionIndex) => {
          const optionText = clean(row[`Option ${letter}`]);
          if (!optionText) return;
          oRows.push({
            'External Question ID': externalId,
            'Option Code': letter,
            'Sequence': optionIndex + 1,
            'Option Text': optionText,
            'Correct': upper(row['Correct Option']) === letter ? 'TRUE' : 'FALSE',
            'Explanation': ''
          });
        });
      }

      for (let requirementIndex = 1; requirementIndex <= 6; requirementIndex += 1) {
        const text = clean(row[`Requirement ${requirementIndex}`]);
        const marks = Number(row[`Req ${requirementIndex} Marks`]);
        if (!text) continue;
        rRows.push({
          'External Question ID': externalId,
          'Requirement Code': String.fromCharCode(64 + requirementIndex),
          'Sequence': requirementIndex,
          'Requirement Text': text,
          'Marks': marks,
          'Suggested Answer': ''
        });
      }
      if (clean(row['Marking Scheme'])) {
        cRows.push({
          'External Question ID': externalId,
          'Requirement Code': '',
          'Criterion ID': 'GENERAL',
          'Sequence': 1,
          'Criterion': clean(row['Marking Scheme']),
          'Marks': Number(row['Total Marks']),
          'Alternative Accepted Answer': '',
          'Partial Marks Allowed': 'YES',
          'AI Marking Note': clean(row['AI Examiner Notes'])
        });
      }
    });

    const qSheet = window.XLSX.utils.json_to_sheet(qRows);
    const rSheet = window.XLSX.utils.json_to_sheet(rRows, { header:['External Question ID','Requirement Code','Sequence','Requirement Text','Marks','Suggested Answer'] });
    const oSheet = window.XLSX.utils.json_to_sheet(oRows, { header:['External Question ID','Option Code','Sequence','Option Text','Correct','Explanation'] });
    const cSheet = window.XLSX.utils.json_to_sheet(cRows, { header:['External Question ID','Requirement Code','Criterion ID','Sequence','Criterion','Marks','Alternative Accepted Answer','Partial Marks Allowed','AI Marking Note'] });
    window.XLSX.utils.book_append_sheet(wb, qSheet, 'Questions');
    window.XLSX.utils.book_append_sheet(wb, rSheet, 'Requirements');
    window.XLSX.utils.book_append_sheet(wb, oSheet, 'MCQ Options');
    window.XLSX.utils.book_append_sheet(wb, cSheet, 'Marking Criteria');
    return window.XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  }

  window.MAM_IMPORT.parseQuestionBankFile = async function parseLLMFriendlyTemplate(file, catalog) {
    const buffer = await file.arrayBuffer();
    const source = window.XLSX.read(buffer, { type: 'array' });
    if (!source.Sheets.QUESTIONS) return previousParse(file, catalog);
    const transformed = legacyWorkbookFromFlat(buffer, file.name);
    const transformedFile = new File([transformed], file.name, { type: MIME });
    const parsed = await previousParse(transformedFile, catalog);
    parsed.fileName = file.name;
    return parsed;
  };

  window.MAM_IMPORT.downloadQuestionBankTemplate = async function downloadLLMFriendlyTemplate(catalog) {
    const buffer = await window.MAM_IMPORT.buildQuestionBankTemplate(catalog);
    const blob = new Blob([buffer], { type: MIME });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'MizanAssess-Question-Bank-LLM-Template.xlsx';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
})();