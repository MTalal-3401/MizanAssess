/* MizanAssess teacher overview redesign. */
(function () {
  'use strict';

  const baseRenderRoute = typeof renderRoute === 'function' ? renderRoute : null;

  function esc(value) { return typeof h === 'function' ? h(value) : String(value ?? ''); }
  function nowStatus(assessment) { return typeof assessmentStatus === 'function' ? assessmentStatus(assessment) : ''; }
  function openCreateAssessment() {
    state.selectedAssessmentId = null;
    if (state.builder) {
      state.builder.subjectId = data.subjects.find(subject => subject.active !== false)?.id || data.subjects[0]?.id || '';
      state.builder.chapterIds = new Set();
      state.builder.selected = new Set();
      state.builder.search = '';
      state.builder.type = '';
      state.builder.difficulty = '';
    }
    nav('assessment-builder');
  }

  window.openTeacherAssessmentBuilder = openCreateAssessment;
  window.openTeacherQuestionImport = function () {
    nav('question-bank');
    setTimeout(() => { if (typeof openQuestionImport === 'function') openQuestionImport(); }, 0);
  };

  function icon(name) {
    const icons = {
      students:'👥', requests:'📋', questions:'📚', open:'📝', completed:'📊', createStudent:'👤', assessment:'🗒️', upload:'⬆️', reports:'📈', subjects:'📖', learning:'🎓', settings:'⚙️'
    };
    return icons[name] || '•';
  }

  function metricCard(iconName, label, value, caption, tone) {
    return `<div class="teacher-home-metric"><div class="teacher-home-metric-icon ${tone || ''}">${icon(iconName)}</div><div><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(caption)}</small></div></div>`;
  }

  function activityRow(iconName, title, description, route) {
    const action = route ? `onclick="nav('${route}')" role="button" tabindex="0"` : '';
    return `<div class="teacher-home-activity" ${action}><div class="teacher-home-activity-icon">${icon(iconName)}</div><div><strong>${esc(title)}</strong><span>${esc(description)}</span></div><div class="teacher-home-activity-arrow">→</div></div>`;
  }

  function quickAction(iconName, title, description, onclick, tone) {
    return `<button class="teacher-home-action ${tone || ''}" onclick="${onclick}"><span>${icon(iconName)}</span><strong>${esc(title)}</strong><small>${esc(description)}</small></button>`;
  }

  function renderTeacherOverviewRedesign() {
    const students = data.students.filter(student => student.status === 'Active');
    const pendingRequests = data.enrolmentRequests.filter(request => String(request.status || '').toLowerCase() === 'pending');
    const questions = data.questions.filter(question => question.active !== false && question.status !== 'Archived');
    const assessments = data.assessments || [];
    const openAssessments = assessments.filter(assessment => nowStatus(assessment) === 'Open');
    const completedAttempts = (data.attempts || []).filter(attempt => ['submitted','marked','released','completed'].includes(String(attempt.status || '').toLowerCase()));
    const upcomingAssessments = assessments.filter(assessment => ['Upcoming','Not announced'].includes(nowStatus(assessment)));
    const closedAssessments = assessments.filter(assessment => ['Closed','Solutions available'].includes(nowStatus(assessment)));
    const expiredAssessments = assessments.filter(assessment => nowStatus(assessment) === 'Closed');

    const recentRows = [];
    if (students.length) {
      const latest = students.slice().sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
      recentRows.push(activityRow('createStudent', latest?.name || `${students.length} active students`, `${students.length} active student profile${students.length === 1 ? '' : 's'} in the LMS.`, 'students'));
    } else recentRows.push(activityRow('createStudent','No student registrations','You have not created any student IDs yet.','students'));

    if (pendingRequests.length) recentRows.push(activityRow('requests', `${pendingRequests.length} enrolment request${pendingRequests.length === 1 ? '' : 's'} awaiting review`, 'Review and approve subject enrolment requests.', 'requests'));
    else recentRows.push(activityRow('requests','No enrolment requests','New subject enrolment requests will appear here.','requests'));

    if (questions.length) recentRows.push(activityRow('questions', `${questions.length} active questions`, 'The Question Bank is ready for assessment creation.', 'question-bank'));
    else recentRows.push(activityRow('questions','No questions added','Upload or import questions to get started.','question-bank'));

    if (assessments.length) recentRows.push(activityRow('assessment', `${assessments.length} assessment${assessments.length === 1 ? '' : 's'} configured`, `${openAssessments.length} currently open.`, 'assessments'));
    else recentRows.push(activityRow('assessment','No assessments created','Create your first assessment when the Question Bank is ready.','assessments'));

    return `<div class="teacher-home-redesign">
      <section class="teacher-home-hero">
        <div class="teacher-home-hero-copy">
          <span class="eyebrow">Teacher portal</span>
          <h1>Welcome back, ${esc(state.user?.name || data.teacherAccount?.name || 'Teacher')}</h1>
          <p>Here’s what’s happening in your LMS today.</p>
          <div class="teacher-home-hero-actions">
            <button class="btn primary" onclick="openStudentForm()">${icon('createStudent')} Create Student ID</button>
            <button class="btn" onclick="openTeacherAssessmentBuilder()">${icon('assessment')} Create Assessment</button>
            <button class="btn" onclick="openTeacherQuestionImport()">${icon('upload')} Upload Questions</button>
            <button class="btn" onclick="nav('assessments')">${icon('reports')} View Reports</button>
          </div>
        </div>
        <div class="teacher-home-hero-art" aria-hidden="true">
          <div class="teacher-home-art-screen"><div class="art-line"></div><div class="art-chart"></div><div class="art-grid"><i></i><i></i><i></i></div></div>
          <div class="teacher-home-art-book"></div><div class="teacher-home-art-cap">⌂</div><div class="teacher-home-art-plant">🌿</div>
        </div>
      </section>

      <section class="teacher-home-metrics">
        ${metricCard('students','Total Students',students.length,'Active students','green')}
        ${metricCard('requests','Pending Requests',pendingRequests.length,'Awaiting approval','blue')}
        ${metricCard('questions','Total Questions',questions.length,'In Question Bank','purple')}
        ${metricCard('open','Open Assessments',openAssessments.length,'Currently active','orange')}
        ${metricCard('completed','Assessments Completed',completedAttempts.length,'Submitted/marked attempts','red')}
      </section>

      <section class="teacher-home-grid-main">
        <div class="panel teacher-home-panel">
          <div class="section-head"><div><h2>Recent Activity</h2><p>Important LMS activity at a glance.</p></div></div>
          <div class="teacher-home-activity-list">${recentRows.join('')}</div>
        </div>
        <div class="panel teacher-home-panel">
          <div class="section-head"><div><h2>Quick Actions</h2><p>Jump directly to the most common teacher tasks.</p></div></div>
          <div class="teacher-home-actions-grid">
            ${quickAction('createStudent','Create Student ID','Add a new student to the LMS','openStudentForm()','green')}
            ${quickAction('assessment','Create Assessment','Build and schedule an assessment','openTeacherAssessmentBuilder()','blue')}
            ${quickAction('upload','Upload Questions','Import questions using the Excel template','openTeacherQuestionImport()','purple')}
            ${quickAction('reports','View Reports','Review assessments and performance','nav(\'assessments\')','orange')}
            ${quickAction('subjects','Manage Subjects','Manage Modules, Units and Concepts','nav(\'subjects\')','teal')}
            ${quickAction('settings','Teacher Profile','Manage your teacher account','nav(\'teacher-profile\')','red')}
          </div>
        </div>
      </section>

      <section class="panel teacher-home-assessment-overview">
        <div class="section-head"><div><h2>Assessment Overview</h2><p>Current assessment lifecycle across the LMS.</p></div><button class="btn small" onclick="nav('assessments')">View all assessments</button></div>
        <div class="teacher-home-assessment-stats">
          <div><span>Not started</span><strong>${upcomingAssessments.length}</strong></div>
          <div><span>In progress</span><strong>${openAssessments.length}</strong></div>
          <div><span>Completed</span><strong>${closedAssessments.length}</strong></div>
          <div><span>Expired</span><strong>${expiredAssessments.length}</strong></div>
        </div>
      </section>
    </div>`;
  }

  if (baseRenderRoute) {
    renderRoute = function renderRouteWithTeacherOverview() {
      if (state.user?.role !== 'student' && state.route === 'home') return renderTeacherOverviewRedesign();
      return baseRenderRoute();
    };
  }
})();
