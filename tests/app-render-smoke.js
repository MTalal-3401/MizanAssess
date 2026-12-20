const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const appElement = { innerHTML: '' };
const toastElement = {
  textContent: '',
  classList: { add() {}, remove() {} }
};
const loginFormElement = { onsubmit: null };

const sandbox = {
  console,
  crypto: webcrypto,
  CustomEvent: class CustomEvent {},
  document: {
    querySelector(selector) {
      if (selector === '#app') return appElement;
      if (selector === '#toast') return toastElement;
      if (selector === '#loginForm') return loginFormElement;
      return null;
    },
    querySelectorAll() { return []; }
  },
  navigator: { clipboard: { async writeText() {} } },
  scrollTo() {},
  setTimeout() {},
  clearTimeout() {},
  Intl,
  Date,
  Map,
  Set
};
sandbox.window = sandbox;
vm.createContext(sandbox);

vm.runInContext(fs.readFileSync(path.join(root, 'assets', 'js', 'data.js'), 'utf8'), sandbox, { filename: 'data.js' });
sandbox.MAM_CONFIG = { USE_SUPABASE_AUTH: false };
vm.runInContext(fs.readFileSync(path.join(root, 'assets', 'js', 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });
// Production registers this CTA after app.js; exercise the same composition in the smoke harness.
vm.runInContext(fs.readFileSync(path.join(root, 'assets', 'js', 'student-ai-marking-cta-hotfix.js'), 'utf8'), sandbox, { filename: 'student-ai-marking-cta-hotfix.js' });

assert.match(appElement.innerHTML, /Sign in/);
assert.doesNotMatch(appElement.innerHTML, /supabase/i);
assert.doesNotMatch(appElement.innerHTML, /\bV\d+(?:\.\d+)*\b/i);

vm.runInContext(`
  data.students.splice(0, data.students.length, {
    id: 'student-smoke', crn: '999999', name: 'Student Smoke', phone: '', email: '',
    mustChangePassword: false, profileComplete: false, status: 'Active',
    enrolledSubjectIds: [], priorExamAttempts: []
  });
  state.user = { role: 'student', studentId: 'student-smoke', name: 'Student Smoke' };
  state.catalogSubjects = [{ dbId: 1, code: 'CAF-1', name: 'Mathematics' }];
  state.onboardingAttempts = [];
  render();
`, sandbox);

assert.match(appElement.innerHTML, /Tell us about yourself/);
assert.match(appElement.innerHTML, /Phone number/);
assert.match(appElement.innerHTML, /Contact email/);
assert.match(appElement.innerHTML, /Exam session/);
assert.match(appElement.innerHTML, /Exam year/);
assert.match(appElement.innerHTML, /Attempt number/);
assert.match(appElement.innerHTML, /Awaiting result/);

vm.runInContext(`
  data.teacherAccount.id = 'teacher-smoke';
  data.teacherAccount.name = 'Teacher Smoke';
  state.user = { role: 'teacher', teacherId: 'teacher-smoke', name: 'Teacher Smoke' };
  state.route = 'home';
  state.modal = 'student-form';
  state.editStudentId = null;
  render();
`, sandbox);

assert.match(appElement.innerHTML, /Create student account/);
assert.match(appElement.innerHTML, /unique one-time password/i);
assert.doesNotMatch(appElement.innerHTML, /temporary password\s*<strong>Password/i);

vm.runInContext(`
  state.temporaryCredential = { crn: '999999', name: 'Student Smoke', temporaryPassword: 'M!7aSmokeOnly' };
  state.modal = 'student-created';
  render();
`, sandbox);

assert.match(appElement.innerHTML, /One-time password/);
assert.match(appElement.innerHTML, /will not be shown again/i);

vm.runInContext(`
  state.temporaryCredential = null;
  state.modal = null;
  state.route = 'question-bank';
  data.academicLevels.splice(0, data.academicLevels.length, { id: 'caf', dbId: 1, code: 'CAF', name: 'General Education', active: true });
  data.subjects.splice(0, data.subjects.length, { id: '1', dbId: 1, levelId: 'caf', academicLevelDbId: 1, code: 'CAF 3', name: 'Digital Literacy', active: true, color: '#315f8a', soft: '#eaf1f7' });
  data.chapters.splice(0, data.chapters.length, { id: '1', dbId: 1, subjectId: '1', code: 'CAF3-CH01', name: 'Data Foundations', number: 1, position: 1, active: true });
  state.catalogSubjectId = data.subjects[0].id;
  render();
`, sandbox);

assert.match(appElement.innerHTML, /Upload question bank/);
assert.match(appElement.innerHTML, /Subjects and chapters/);
assert.match(appElement.innerHTML, /New subject/);
assert.match(appElement.innerHTML, /New chapter/);
assert.match(appElement.innerHTML, /downloadQuestionBankTemplate\(\)/);
assert.doesNotMatch(appElement.innerHTML, /href="templates\/MizanAssess-Question-Bank-Import\.xlsx"/);

vm.runInContext(`
  state.modal = 'question-import';
  render();
`, sandbox);

assert.match(appElement.innerHTML, /Upload to database/);
assert.match(appElement.innerHTML, /validated before anything is written/i);

vm.runInContext(`
  state.modal = null;
  state.route = 'assessments';
  data.students[0].id = 'stu-student-smoke';
  data.assessments.splice(0, data.assessments.length, {
    id: 'assessment-smoke', publicId: 'assessment-smoke', subjectId: '1', title: 'Written Assessment',
    chapterIds: ['1'], questionIds: ['question-smoke'], marks: 10, duration: 60,
    status: 'published', releaseAt: '2026-08-27T08:00:00Z', deadlineAt: '2026-08-28T08:00:00Z'
  });
  data.attempts.splice(0, data.attempts.length, {
    id: 'attempt-smoke', publicId: 'attempt-smoke', assessmentId: 'assessment-smoke',
    studentId: 'stu-student-smoke', status: 'submitted', submittedAt: '2026-08-27T09:00:00Z',
    marks: null, maxMarks: 10, examinerComment: 'Submitted and awaiting marking.'
  });
  render();
`, sandbox);

assert.match(appElement.innerHTML, /Marking queue/);
assert.match(appElement.innerHTML, /Awaiting marking/);

vm.runInContext(`
  state.route = 'student-attempt';
  state.attemptDetail = {
    attempt: { id: 'attempt-smoke', publicId: 'attempt-smoke', status: 'submitted', submittedAt: '2026-08-27T09:00:00Z', marks: null, maxMarks: 10 },
    assessment: { id: 'assessment-smoke', publicId: 'assessment-smoke', subjectId: '1', title: 'Written Assessment' },
    questions: [{ id: 'version-smoke', versionId: 1, chapterId: '1', title: 'Written question', type: 'Short', text: 'Explain the control.', marks: 10, options: [], requirements: [], solution: { correctOption: null, suggestedAnswer: 'Expected answer', markingScheme: 'Award up to 10 marks.' } }],
    answers: [{ questionVersionId: 'version-smoke', selectedOption: null, textAnswer: 'Student answer', autoAwardedMarks: null, teacherAwardedMarks: null, teacherFeedback: '' }]
  };
  state.selectedAttemptId = 'attempt-smoke';
  render();
`, sandbox);

assert.match(appElement.innerHTML, /Review and mark/);
assert.match(appElement.innerHTML, /Marking reference/);
assert.match(appElement.innerHTML, /Publish final result/);

vm.runInContext(`
  data.students[0].mustChangePassword = false;
  data.students[0].profileComplete = true;
  state.user = { role: 'student', studentId: 'stu-student-smoke', name: 'Student Smoke' };
  state.route = 'exam';
  state.currentQuestion = 0;
  state.exam = {
    attempt: { id: 'attempt-live', publicId: '3ebd66e7-e676-4d8b-a8a4-1bf1ac017bbb', status: 'in_progress', dueAt: '2099-08-27T10:00:00Z' },
    assessment: { id: 'assessment-smoke', subjectId: '1', title: 'Written Assessment' },
    questions: [{ id: 'version-smoke', versionId: 1, subjectId: '1', chapterId: '1', title: 'Written question', type: 'Short', text: 'Explain the control.', marks: 10, options: [], requirements: [] }],
    answers: [], files: []
  };
  render();
`, sandbox);

assert.match(appElement.innerHTML, /Upload handwritten answer pages/);
assert.match(appElement.innerHTML, /application\/pdf,image\/jpeg,image\/png,image\/webp/);
assert.match(appElement.innerHTML, /100 MB across this assessment/i);
assert.match(appElement.innerHTML, /no page-count limit/i);

vm.runInContext(`
  state.exam = null;
  state.route = 'result';
  state.showPublishedAnswers = false;
  state.attemptDetail = {
    attempt: { id: 'attempt-smoke', publicId: '3ebd66e7-e676-4d8b-a8a4-1bf1ac017bbb', status: 'submitted', submittedAt: '2026-08-27T09:00:00Z', marks: null, maxMarks: 10, aiReport: null },
    assessment: { id: 'assessment-smoke', publicId: 'assessment-smoke', subjectId: '1', title: 'Written Assessment' },
    questions: [{ id: 'version-smoke', versionId: 1, chapterId: '1', title: 'Written question', type: 'Short', text: 'Explain the control.', marks: 10, options: [], requirements: [], solution: null }],
    answers: [{ questionVersionId: 'version-smoke', selectedOption: null, textAnswer: 'Student answer', autoAwardedMarks: null, teacherAwardedMarks: null, aiAwardedMarks: null }],
    files: []
  };
  render();
`, sandbox);

assert.doesNotMatch(appElement.innerHTML, /Generate mock review draft/, 'Default preview must not advertise paid or mock AI');
vm.runInContext("window.MIZAN_RUNTIME_CONFIG={MOCK_AI_ENABLED:true};render()",sandbox);
assert.match(appElement.innerHTML, /Generate mock review draft/);

vm.runInContext(`
  state.attemptDetail.attempt = {
    ...state.attemptDetail.attempt,
    status: 'marked', marks: 7, markedAt: '2026-08-27T09:05:00Z', aiMarkedAt: '2026-08-27T09:05:00Z',
    aiReport: { overallSummary: 'Good control explanation.', strengths: ['Clear rationale'], improvements: ['Add one example'], reviewRequired: false }
  };
  state.attemptDetail.questions[0].solution = { correctOption: null, suggestedAnswer: 'Published expected answer', markingScheme: 'Award up to 10 marks.' };
  state.attemptDetail.answers[0] = { ...state.attemptDetail.answers[0], aiAwardedMarks: 7, aiFeedback: 'Well explained.', aiStrengths: ['Relevant point'], aiImprovements: ['Add detail'], aiConfidence: 0.91 };
  state.attemptDetail.files = [{ id: 42, questionVersionId: 'version-smoke', originalName: 'answer.pdf', sizeBytes: 2000, processingStatus: 'deleted', deletedAt: '2026-08-27T09:05:00Z' }];
  render();
`, sandbox);

assert.match(appElement.innerHTML, /View Solutions/);
assert.doesNotMatch(appElement.innerHTML, /Published expected answer/);
assert.match(appElement.innerHTML, /Processed and securely removed/);
assert.match(appElement.innerHTML, /AI performance feedback/);

vm.runInContext('togglePublishedAnswers();', sandbox);
assert.match(appElement.innerHTML, /Published expected answer/);
assert.match(appElement.innerHTML, /Hide Solutions/);

console.log('App render smoke checks passed.');
