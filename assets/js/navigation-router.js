/* MizanAssess Phase 1B: URL history, guarded routing, session rehydration.
   All routes are role checked; URLs never authorize a database operation. */
(function () {
  'use strict';
  if (window.MAM_ROUTER) return;

  const originals = {
    nav: window.nav, openSubject: window.openSubject,
    openStudent: window.openStudent, newAssessment: window.newAssessment,
    editAssessment: window.editAssessment,
    openResult: window.openResult, openTeacherAttempt: window.openTeacherAttempt,
    startAssessment: window.startAssessment,
    submitSavedAttempt: window.submitSavedAttempt,
    confirmSubmit: window.confirmSubmit, exitExam: window.exitExam,
    logout: window.logout
  };
  let restoring = false;
  let busy = false;
  let dirtyBuilder = false;
  let previousUrl = window.location.pathname + window.location.search + window.location.hash;

  const validId = value => typeof value === 'string' && /^[A-Za-z0-9-]{1,110}$/.test(value);
  const relative = () => window.location.pathname + window.location.search + window.location.hash;
  const role = () => state?.user?.role === 'student' ? 'student' :
    state?.user?.role === 'teacher' ? 'teacher' : null;
  const prefix = () => role() === 'teacher' ? '/teacher/' : '/student/';
  const sanitize = value => validId(String(value || '')) ? String(value) : '';
  const home = () => '#'+prefix()+'home';
  const title = () => {
    if (!role()) return 'MizanAssess';
    return 'MizanAssess · '+String(state.route || 'home').replace(/-/g,' ');
  };

  function currentHash() {
    if (!role()) return '#/login';
    const s = state;
    if (s.route === 'exam') {
      const id = sanitize(s.exam?.attempt?.publicId || s.exam?.attempt?.id);
      return id ? '#/student/exam/'+id : '#/student/home';
    }
    if (s.route === 'subject') {
      const id = sanitize(s.selectedSubjectId);
      return id ? '#/student/subjects/'+id : '#/student/subjects';
    }
    if (s.route === 'result') {
      const id = sanitize(s.selectedAttemptId);
      return id ? '#/student/attempts/'+id : '#/student/attempts';
    }
    if (s.route === 'student-detail') {
      const id = sanitize(s.selectedStudentId);
      return id ? '#/teacher/students/'+id : '#/teacher/students';
    }
    if (s.route === 'student-attempt') {
      const id = sanitize(s.selectedAttemptId);
      return id ? '#/teacher/attempts/'+id : '#/teacher/assessments';
    }
    if (s.route === 'builder') {
      const id = sanitize(s.selectedAssessmentId);
      return id ? '#/teacher/assessments/'+id : '#/teacher/assessments/new';
    }
    if (s.route === 'teacher-assessment-preview') return '#/teacher/assessments';
    const allowed = role() === 'student' ?
      ['home','subjects','enrolment','attempts','profile'] :
      ['home','students','requests','question-bank','assessments',
       'subjects','teacher-profile'];
    return '#'+prefix()+(allowed.includes(s.route) ? s.route : 'home');
  }

  function parseHash(value) {
    if (value === '#/login' || value === '' || value === '#') return {type:'login'};
    if (!value.startsWith('#/')) return null;
    let path;
    try { path = value.slice(2).split('/').map(decodeURIComponent); }
    catch (_) { return null; }
    if (path.some(segment => !validId(segment))) return null;
    const [section, screen, item, extra] = path;
    if (extra || !['teacher','student'].includes(section)) return null;
    if (section === 'teacher') {
      if (screen === 'assessments' && item === 'new') return {role:section,route:'builder',fresh:true};
      if (screen === 'assessments' && item) return {role:section,route:'builder',id:item};
      if (screen === 'students' && item) return {role:section,route:'student-detail',id:item};
      if (screen === 'attempts' && item) return {role:section,route:'student-attempt',id:item};
      if (!item && ['home','students','requests','question-bank','assessments','subjects','teacher-profile'].includes(screen))
        return {role:section,route:screen};
    } else {
      if (screen === 'subjects' && item) return {role:section,route:'subject',id:item};
      if (screen === 'attempts' && item) return {role:section,route:'result',id:item};
      if (screen === 'exam' && item) return {role:section,route:'exam',id:item};
      if (!item && ['home','subjects','enrolment','attempts','profile'].includes(screen))
        return {role:section,route:screen};
    }
    return null;
  }

  function writeHistory(mode) {
    if (restoring) return;
    const next = currentHash();
    const url = window.location.pathname + window.location.search + next;
    if (relative() !== url) window.history[mode === 'replace' ? 'replaceState' : 'pushState']({mamLms: true}, '', url);
    else if (mode === 'replace') window.history.replaceState({mamLms: true}, '', url);
    previousUrl = url;
    document.title = title();
  }

  function guardBuilder() {
    if (state.route !== 'builder' || !dirtyBuilder) return true;
    return window.confirm('This assessment has unsaved changes. Leave without saving?');
  }

  async function safeExamExit() {
    const s = state;
    if (s.route !== 'exam') return true;
    if (s.submittingAttempt || busy) return false;
    if (!window.confirm('Save your answer and leave the assessment? Your attempt will remain in progress.')) return false;
    busy = true;
    try {
      const question = s.exam?.questions?.[s.currentQuestion];
      if (question && typeof window.persistAnswer === 'function') {
        const saved = await window.persistAnswer(question,true);
        if (!saved) {
          window.toast('Your latest answer could not be saved. Stay in the assessment and retry.');
          return false;
        }
      }
      await originals.exitExam();
      return true;
    } catch (error) {
      window.toast('The assessment could not be saved. Please retry.');
      return false;
    } finally { busy = false; }
  }

  async function applyRoute(parsed) {
    if (!role()) return false;
    if (!parsed || parsed.type === 'login' || parsed.role !== role()) parsed = {role:role(),route:'home'};
    const s = state;
    s.modal = null;
    const r = parsed.route;
    if (r === 'exam') {
      // Never recreate an examination from URL-only state.
      // Student must resume via the server-validated Start/Resume action.
      if (s.exam && sanitize(s.exam.attempt?.publicId || s.exam.attempt?.id) === parsed.id) {
        s.route='exam'; window.render(); return true;
      }
      s.route='attempts'; window.render(); return false;
    }
    if (r === 'builder') {
      if (parsed.fresh) { originals.newAssessment(); dirtyBuilder=false; return true; }
      if (!window.getAssessment(parsed.id)) { s.route='assessments'; window.render(); return false; }
      originals.editAssessment(parsed.id); dirtyBuilder=false; return true;
    }
    if (r === 'student-detail') {
      if (!window.getStudent(parsed.id)) { s.route='students'; window.render(); return false; }
      originals.openStudent(parsed.id); return true;
    }
    if (r === 'subject') {
      if (!window.getSubject(parsed.id)) { s.route='subjects'; window.render(); return false; }
      const subject = window.getSubject(parsed.id);
      const student = window.currentStudent();
      if (!student?.enrolledSubjectIds?.includes(subject.id)) {
        s.route='subjects'; window.render(); return false;
      }
      originals.openSubject(parsed.id); return true;
    }
    if (r === 'result' || r === 'student-attempt') {
      const record = data.attempts.find(x => x.id === parsed.id);
      if (!record || (role()==='student' && record.studentId !== window.currentStudent()?.id)) {
        s.route = role()==='student' ? 'attempts' : 'assessments'; window.render(); return false;
      }
      try {
        if (r==='result') await originals.openResult(parsed.id);
        else await originals.openTeacherAttempt(parsed.id);
        return s.route===r;
      } catch (_) {
        s.route=role()==='student'?'attempts':'assessments'; window.render(); return false;
      }
    }
    s.route = r;
    if (r !== 'result') s.resultQuestionFilter = 'all';
    window.render();
    window.scrollTo(0,0);
    return true;
  }

  async function restoreFromLocation() {
    if (restoring) return;
    const before = previousUrl;
    const destination = relative();
    const wanted = parseHash(window.location.hash);
    if (!role()) {
      // Browser Back after logout must not leave a protected-looking URL visible.
      window.history.replaceState({mamLms:true},'',window.location.pathname+window.location.search+'#/login');
      previousUrl=relative();
      return;
    }
    if (state.route==='exam' && (!wanted || wanted.route!=='exam' ||
        wanted.id!==sanitize(state.exam?.attempt?.publicId || state.exam?.attempt?.id))) {
      // Popstate has already moved the browser. Restore the examination first.
      window.history.pushState({mamLms:true},'',before);
      previousUrl=before;
      if (!await safeExamExit()) return;
      // Back already advanced history. After the server save succeeds, commit
      // the requested URL instead of leaving the address bar on the old exam.
      window.history.replaceState({mamLms:true},'',destination);
    } else if (!guardBuilder()) {
      window.history.pushState({mamLms:true},'',before);
      previousUrl=before;
      return;
    }
    restoring=true;
    try {
      const ok = await applyRoute(wanted);
      if (!ok || !wanted || wanted.role!==role())
        window.history.replaceState({mamLms:true},'',window.location.pathname+window.location.search+currentHash());
      previousUrl=relative();
      dirtyBuilder=false;
      document.title=title();
    } finally { restoring=false; }
  }

  function wrapSync(name,shouldGuard) {
    const original=originals[name];
    if (typeof original!=='function') return;
    window[name]=function () {
      if (shouldGuard && !guardBuilder()) return;
      const result=original.apply(this,arguments);
      if (name==='newAssessment' || name==='editAssessment') dirtyBuilder=false;
      writeHistory('push');
      return result;
    };
  }

  const oldNav=originals.nav;
  window.nav=function(route) {
    if (state.route==='exam' && route!=='exam') {
      window.toast('Use Save & exit to leave your assessment.'); return;
    }
    if (state.route==='builder' && route!=='builder' && !guardBuilder()) return;
    const result=oldNav.apply(this,arguments);
    if (route!=='builder') dirtyBuilder=false;
    writeHistory('push');
    return result;
  };
  ['openSubject','openStudent','newAssessment','editAssessment'].forEach(n=>wrapSync(n,true));

  for (const name of ['openResult','openTeacherAttempt','startAssessment','submitSavedAttempt','confirmSubmit']) {
    const original=originals[name];
    if (typeof original!=='function') continue;
    window[name]=async function () {
      const result=await original.apply(this,arguments);
      writeHistory(name==='confirmSubmit' || name==='submitSavedAttempt' ? 'replace' : 'push');
      return result;
    };
  }
  // The redesigned Student assessment modal starts the exam through
  // beginAssessmentNow(), which bypasses the public startAssessment wrapper.
  // Record that transition after the server confirms the attempt began.
  if (typeof window.beginAssessmentNow === 'function') {
    const originalBegin = window.beginAssessmentNow;
    window.beginAssessmentNow = async function () {
      const result = await originalBegin.apply(this,arguments);
      if (state.route === 'exam' && state.exam) writeHistory('push');
      return result;
    };
  }
  window.exitExam=async function () {
    if (!await safeExamExit()) return;
    writeHistory('replace');
  };
  window.logout=async function () {
    dirtyBuilder=false;
    const result=await originals.logout.apply(this,arguments);
    writeHistory('replace');
    return result;
  };

  document.addEventListener('input',function (e) {
    if (state?.route==='builder' && e.target?.closest('#app')) dirtyBuilder=true;
  },true);
  document.addEventListener('change',function (e) {
    if (state?.route==='builder' && e.target?.closest('#app')) dirtyBuilder=true;
  },true);
  for(const name of ['toggleChapter','toggleBuilderQ','toggleBuilderStudent','changeBuilderSubject']){
    const original=window[name];
    if(typeof original!=='function') continue;
    window[name]=function(){ if(state?.route==='builder') dirtyBuilder=true; return original.apply(this,arguments); };
  }
  window.addEventListener('popstate',restoreFromLocation);
  window.addEventListener('hashchange',function(){ if(relative()!==previousUrl)restoreFromLocation(); });
  window.addEventListener('beforeunload',function(e) {
    if ((state?.route==='builder' && dirtyBuilder) || state?.route==='exam') {
      e.preventDefault(); e.returnValue='';
    }
  });

  async function afterLogin() {
    if (!role()) return;
    const wanted=parseHash(window.location.hash);
    if (wanted && wanted.role===role()) {
      restoring=true;
      try { await applyRoute(wanted); }
      finally { restoring=false; }
    }
    writeHistory('replace');
  }

  async function resumeSession() {
    const service=window.MAM_SUPABASE;
    if (!service?.configured() || role()) { if (role()) writeHistory('replace'); return; }
    try {
      const session=await service.getSession();
      if (!session) return;
      // getMyProfile internally calls auth.getUser() and checks live profile status.
      const profile=await service.getMyProfile();
      if (!profile || profile.status!=='Active' ||
          !['student','teacher','admin'].includes(profile.role)) return;
      const studentRole=profile.role==='student';
      if (studentRole) {
        const [catalog,enrolments,assessments,attempts]=await Promise.all([
          service.getAcademicCatalog(false),service.listEnrolmentData(),
          service.listAssessments({teacher:false}),service.listAssessmentAttempts()
        ]);
        window.applyAcademicCatalog(catalog);
        const attemptsPrior=(profile.prior_exam_attempts||[]).map(window.hydratePriorAttempt);
        let student=data.students.find(x=>x.userId===profile.id);
        if (!student) {
          student={id:'stu-'+profile.id,userId:profile.id,crn:profile.crn,
            authEmail:session.user?.email||'',email:profile.contact_email||'',
            mustChangePassword:Boolean(profile.must_change_password),
            profileComplete:Boolean(profile.profile_complete),
            name:profile.name||profile.crn,phone:profile.phone||'',status:profile.status,
            enrolledSubjectIds:[],priorExamAttempts:attemptsPrior};
          data.students.push(student);
        } else {
          Object.assign(student,{name:profile.name,phone:profile.phone||'',email:profile.contact_email||'',
            mustChangePassword:Boolean(profile.must_change_password),
            profileComplete:Boolean(profile.profile_complete),priorExamAttempts:attemptsPrior});
        }
        window.applyEnrolmentData(enrolments);
        data.questions.splice(0,data.questions.length);
        window.applyAssessmentData(assessments,attempts);
        state.user={role:'student',studentId:student.id,name:student.name,authEmail:student.authEmail};
        state.route='home';
      } else {
        const [catalog,students,questions,enrolments,assessments,attempts]=await Promise.all([
          service.getAcademicCatalog(true),service.listStudents(),service.getQuestions(),
          service.listEnrolmentData(),service.listAssessments({teacher:true}),
          service.listAssessmentAttempts()
        ]);
        window.applyAcademicCatalog(catalog);
        students.forEach(item=>{item.priorExamAttempts=(item.priorExamAttempts||[]).map(window.hydratePriorAttempt);});
        data.students.splice(0,data.students.length,...students);
        data.questions.splice(0,data.questions.length,...questions);
        window.applyEnrolmentData(enrolments);
        window.applyAssessmentData(assessments,attempts);
        Object.assign(data.teacherAccount,{
          id:profile.teacher_id||data.teacherAccount.id,
          name:profile.name||data.teacherAccount.name,
          phone:profile.phone||'',email:profile.contact_email||''
        });
        state.user={role:'teacher',teacherId:data.teacherAccount.id,
          name:data.teacherAccount.name,email:data.teacherAccount.email};
        state.route='home';
      }
      window.render();
      await afterLogin();
    } catch(error) {
      // Do not expose protected screens on an incomplete or failed bootstrap.
      state.user=null;
      state.route='home';
      window.render();
      window.toast('Session restoration failed. Please sign in again.');
    }
  }
  window.MAM_ROUTER={parseHash,currentHash,afterLogin,resumeSession,markSaved:()=>{dirtyBuilder=false;}};
  resumeSession();
})();