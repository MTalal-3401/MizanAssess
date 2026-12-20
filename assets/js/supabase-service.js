/* MizanAssess data and authentication service. */
(function () {
  const cfg = window.MAM_CONFIG || {};
  const client = () => window.supabaseClient;

  function configured() {
    return Boolean(window.MAM_SUPABASE_CONFIGURED && client());
  }

  function loginEmail(identifier) {
    const value = String(identifier || '').trim().toLowerCase();
    return value.includes('@') ? value : `${value}@candidate.invalid`;
  }

  function setStatus(status, detail = '') {
    window.MAM_SUPABASE_STATUS = status;
    window.MAM_SUPABASE_STATUS_DETAIL = detail;
    window.dispatchEvent(new CustomEvent('mam:supabase-status', { detail: { status, detail } }));
  }

  async function ping() {
    if (!configured()) {
      setStatus('not-configured');
      return { ok: false, status: 'not-configured' };
    }

    setStatus('checking');
    try {
      const url = cfg.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/health';
      const response = await fetch(url, {
        method: 'GET',
        headers: { apikey: cfg.SUPABASE_PUBLISHABLE_KEY }
      });
      if (!response.ok) throw new Error(`Authentication service returned HTTP ${response.status}`);
      setStatus('connected');
      return { ok: true, status: 'connected' };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection failed';
      setStatus('connection-error', message);
      return { ok: false, status: 'connection-error', error: message };
    }
  }

  async function requireUser() {
    if (!configured()) throw new Error('The authentication service is not configured.');
    const { data, error } = await client().auth.getUser();
    if (error) throw error;
    if (!data?.user) throw new Error('No authenticated user.');
    return data.user;
  }

  async function signInStudent(crn, password) {
    if (!configured()) throw new Error('The authentication service is not configured.');
    const email = loginEmail(crn);
    const { data, error } = await client().auth.signInWithPassword({ email, password });
    if (error) throw error;
    try {
      const profile = await getMyProfile();
      if (!profile || profile.role !== 'student' || profile.status !== 'Active') {
        throw new Error('This account does not have active student access.');
      }
      return { ...data, profile, loginEmail: email, crn: profile.crn || String(crn).trim() };
    } catch (profileError) {
      await client().auth.signOut();
      throw profileError;
    }
  }

  async function signInTeacher(teacherId, password) {
    if (!configured()) throw new Error('The authentication service is not configured.');
    const email = loginEmail(teacherId);
    const { data, error } = await client().auth.signInWithPassword({ email, password });
    if (error) throw error;
    try {
      const profile = await getMyProfile();
      if (!profile || !['teacher', 'admin'].includes(profile.role) || profile.status !== 'Active') {
        throw new Error('This account does not have active teacher access.');
      }
      return { ...data, profile, loginEmail: email, teacherId: profile.teacher_id || String(teacherId).trim() };
    } catch (profileError) {
      await client().auth.signOut();
      throw profileError;
    }
  }

  async function signOut() {
    if (!configured()) return;
    const { error } = await client().auth.signOut();
    if (error) console.warn('MizanAssess sign-out warning:', error.message);
  }

  async function updatePassword(password) {
    const user = await requireUser();
    const { data, error } = await client().auth.updateUser({
      password,
      data: { ...(user.user_metadata || {}), must_change_password: false }
    });
    if (error) throw error;
    return data;
  }

  async function getSession() {
    if (!configured()) return null;
    const { data, error } = await client().auth.getSession();
    if (error) throw error;
    return data.session;
  }

  function mapAttempt(row) {
    const subject = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects;
    return {
      id: String(row.id),
      subjectDbId: Number(row.subject_id),
      subjectCode: subject?.code || '',
      subjectName: subject?.name || '',
      examSession: row.exam_session,
      examYear: Number(row.exam_year),
      attemptNumber: Number(row.attempt_number),
      result: row.result,
      marks: row.marks == null ? null : Number(row.marks),
      notes: row.notes || ''
    };
  }

  async function getMyProfile() {
    if (!configured()) return null;
    const user = await requireUser();
    const { data, error } = await client()
      .from('profiles')
      .select('user_id, username, display_name, role, student_number, active')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;

    const metadata = user.user_metadata || {};
    const detailsResult = await client()
      .from('student_profile_details')
      .select('phone, contact_email, profile_completed_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (detailsResult.error) throw detailsResult.error;

    const details = detailsResult.data;
    const attempts = [];

    return {
      id: data.user_id,
      username: data.username,
      role: data.role,
      crn: data.student_number || (data.role === 'student' ? data.username : null),
      teacher_id: ['teacher', 'admin'].includes(data.role) ? data.username : null,
      name: data.display_name || metadata.display_name || data.username,
      phone: details?.phone ?? metadata.phone ?? '',
      contact_email: details?.contact_email ?? metadata.contact_email ?? user.email ?? '',
      status: data.active ? 'Active' : 'Inactive',
      must_change_password: Boolean(metadata.must_change_password),
      profile_complete: data.role !== 'student' || Boolean(details?.profile_completed_at),
      prior_exam_attempts: attempts
    };
  }

  async function getCatalogSubjects() {
    const catalog = await getAcademicCatalog(false);
    return catalog.subjects.map(subject => ({
      dbId: subject.dbId,
      code: subject.code,
      name: subject.name,
      slug: subject.slug,
      academicLevelId: subject.academicLevelDbId,
      academicLevel: catalog.levels.find(level => level.id === subject.levelId) || null
    }));
  }

  const catalogColors = [
    ['#315f8a', '#eaf1f7'], ['#8a553b', '#f7eee9'], ['#3e6f62', '#eaf3f0'],
    ['#6f5480', '#f2edf4'], ['#9a6a24', '#faf2e4'], ['#416d52', '#ecf4ef'],
    ['#775b58', '#f4eeee'], ['#3f6f77', '#ebf3f4']
  ];

  function paletteFor(code) {
    const index = Array.from(String(code || '')).reduce((total, character) => total + character.charCodeAt(0), 0) % catalogColors.length;
    return catalogColors[index];
  }

  async function getAcademicCatalog(includeInactive = false) {
    if (!configured()) return { levels: [], subjects: [], chapters: [] };
    let levelsQuery = client().from('academic_levels').select('id, code, name, active').order('code');
    let subjectsQuery = client().from('subjects').select('id, academic_level_id, code, slug, name, active').order('academic_level_id').order('code');
    let chaptersQuery = client().from('chapters').select('id, subject_id, code, name, position, active').order('subject_id').order('position').order('code');
    if (!includeInactive) {
      levelsQuery = levelsQuery.eq('active', true);
      subjectsQuery = subjectsQuery.eq('active', true);
      chaptersQuery = chaptersQuery.eq('active', true);
    }
    const [levelsResult, subjectsResult, chaptersResult] = await Promise.all([levelsQuery, subjectsQuery, chaptersQuery]);
    if (levelsResult.error) throw levelsResult.error;
    if (subjectsResult.error) throw subjectsResult.error;
    if (chaptersResult.error) throw chaptersResult.error;

    const levels = (levelsResult.data || []).map(row => ({
      id: String(row.id), dbId: Number(row.id), code: row.code, name: row.name, active: Boolean(row.active)
    }));
    const subjects = (subjectsResult.data || []).map(row => {
      const [color, soft] = paletteFor(row.code);
      return {
        id: String(row.id), dbId: Number(row.id), levelId: String(row.academic_level_id),
        academicLevelDbId: Number(row.academic_level_id), code: row.code, slug: row.slug,
        name: row.name, active: Boolean(row.active), color, soft
      };
    });
    const chapters = (chaptersResult.data || []).map(row => ({
      id: String(row.id), dbId: Number(row.id), subjectId: String(row.subject_id),
      code: row.code, name: row.name, number: Number(row.position), position: Number(row.position),
      active: Boolean(row.active)
    }));
    return { levels, subjects, chapters };
  }

  function slugify(value) {
    return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  async function saveSubject(values) {
    await requireUser();
    const payload = {
      academic_level_id: Number(values.academicLevelId),
      code: String(values.code || '').trim().toUpperCase(),
      name: String(values.name || '').trim(),
      slug: slugify(values.code || values.name),
      active: values.active !== false
    };
    const query = values.id
      ? client().from('subjects').update(payload).eq('id', Number(values.id))
      : client().from('subjects').insert(payload);
    const { data, error } = await query.select('id, academic_level_id, code, slug, name, active').single();
    if (error) throw error;
    return data;
  }

  async function deleteSubject(id) {
    await requireUser();
    const { error } = await client().from('subjects').delete().eq('id', Number(id));
    if (error) throw error;
  }

  async function saveChapter(values) {
    await requireUser();
    const payload = {
      subject_id: Number(values.subjectId),
      code: String(values.code || '').trim().toUpperCase(),
      name: String(values.name || '').trim(),
      position: Number(values.position),
      active: values.active !== false
    };
    const query = values.id
      ? client().from('chapters').update(payload).eq('id', Number(values.id))
      : client().from('chapters').insert(payload);
    const { data, error } = await query.select('id, subject_id, code, name, position, active').single();
    if (error) throw error;
    return data;
  }

  async function deleteChapter(id) {
    await requireUser();
    const { error } = await client().from('chapters').delete().eq('id', Number(id));
    if (error) throw error;
  }

  function firstRelation(value) {
    return Array.isArray(value) ? value[0] : value;
  }

  async function getQuestions() {
    if (!configured()) return [];
    const { data, error } = await client()
      .from('questions')
      .select('id, external_id, subject_id, chapter_id, topic, question_type, question_text, scenario, difficulty, marks, suggested_minutes, source, status, question_options(option_key, option_text), question_requirements(label, requirement_text, marks, position), question_solutions(correct_option, suggested_answer, marking_scheme)')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    const typeLabels = { mcq: 'MCQ', short: 'Short', case_study: 'Case Study' };
    const difficultyLabels = { easy: 'Basic', moderate: 'Moderate', hard: 'Advanced' };
    return (data || []).map(row => {
      const options = (row.question_options || []).slice().sort((a, b) => a.option_key.localeCompare(b.option_key));
      const requirements = (row.question_requirements || []).slice().sort((a, b) => Number(a.position) - Number(b.position));
      const solution = firstRelation(row.question_solutions) || {};
      return {
        id: String(row.id), dbId: Number(row.id), externalId: row.external_id,
        subjectId: String(row.subject_id), chapterId: String(row.chapter_id),
        title: row.topic, text: row.question_text, scenario: row.scenario || '',
        type: typeLabels[row.question_type] || row.question_type,
        difficulty: difficultyLabels[row.difficulty] || row.difficulty,
        marks: Number(row.marks), suggestedMinutes: Number(row.suggested_minutes),
        source: row.source || '', status: String(row.status || 'draft').replace(/^./, character => character.toUpperCase()),
        options: options.map(option => option.option_text),
        correct: solution.correct_option ? Math.max(0, solution.correct_option.charCodeAt(0) - 65) : null,
        requirements: requirements.map(item => ({ label: item.label, text: item.requirement_text, marks: Number(item.marks) })),
        suggestedAnswer: solution.suggested_answer || '', markingScheme: solution.marking_scheme || ''
      };
    });
  }

  async function importQuestionBank(file) {
    await requireUser();
    const { data, error } = await client().rpc('import_question_batch', {
      p_file_name: file.fileName,
      p_file_sha256: file.fileSha256,
      p_rows: file.rows
    });
    if (error) throw error;
    return data;
  }

  function normalizeAttempts(attempts) {
    return (attempts || []).map(attempt => {
      const subjectId = Number(attempt.subjectDbId ?? attempt.subject_id);
      if (!Number.isInteger(subjectId) || subjectId <= 0) {
        throw new Error('Select a valid paper for every prior attempt.');
      }
      return {
        subject_id: subjectId,
        exam_session: String(attempt.examSession || attempt.exam_session || '').toLowerCase(),
        exam_year: Number(attempt.examYear ?? attempt.exam_year),
        attempt_number: Number(attempt.attemptNumber ?? attempt.attempt_number),
        result: String(attempt.result || '').toLowerCase(),
        marks: attempt.marks === '' || attempt.marks == null ? null : Number(attempt.marks),
        notes: String(attempt.notes || '').trim() || null
      };
    });
  }

  async function completeStudentOnboarding(values, attempts = []) {
    const user = await requireUser();
    const normalized = []; // External exam history is not collected.
    const { data, error } = await client().rpc('complete_student_onboarding', {
      p_display_name: values.name,
      p_phone: values.phone || '',
      p_contact_email: values.contactEmail || '',
      p_attempts: normalized
    });
    if (error) throw error;

    const { error: metadataError } = await client().auth.updateUser({
      data: {
        ...(user.user_metadata || {}),
        display_name: values.name,
        phone: values.phone || '',
        contact_email: values.contactEmail || '',
        must_change_password: false,
        profile_complete: true
      }
    });
    if (metadataError) throw metadataError;
    return data;
  }

  async function updateMyProfile(values) {
    const user = await requireUser();
    const profile = await getMyProfile();
    if (profile?.role === 'student') {
      return completeStudentOnboarding(values, values.attempts ?? profile.prior_exam_attempts);
    }

    const { error: profileError } = await client().rpc('update_my_profile', {
      p_display_name: values.name,
      p_phone: values.phone || '',
      p_contact_email: values.contactEmail || ''
    });
    if (profileError) throw profileError;
    const { data, error } = await client().auth.updateUser({
      data: {
        ...(user.user_metadata || {}),
        display_name: values.name,
        phone: values.phone || '',
        contact_email: values.contactEmail || ''
      }
    });
    if (error) throw error;
    return data;
  }

  async function functionErrorMessage(error, fallback) {
    try {
      if (error?.context && typeof error.context.json === 'function') {
        const body = await error.context.json();
        if (body?.error) return body.error;
      }
    } catch (_) {
      // Keep the safe fallback when the response body is unavailable.
    }
    return error?.message || fallback;
  }

  async function createStudentAccount(values) {
    await requireUser();
    const { data, error } = await client().functions.invoke('create-student-account', {
      body: {
        crn: values.crn,
        name: values.name,
        phone: values.phone || '',
        contactEmail: values.contactEmail || '',
        active: values.active !== false
      }
    });
    if (error) throw new Error(await functionErrorMessage(error, 'The student account could not be created.'));
    if (data?.error) throw new Error(data.error);
    return data;
  }

  async function listStudents() {
    if (!configured()) return [];
    const { data: profiles, error: profilesError } = await client()
      .from('profiles')
      .select('user_id, username, display_name, student_number, active')
      .eq('role', 'student')
      .order('display_name');
    if (profilesError) throw profilesError;
    if (!profiles?.length) return [];

    const ids = profiles.map(profile => profile.user_id);
    const detailsResult = await client().from('student_profile_details')
      .select('user_id, phone, contact_email, profile_completed_at').in('user_id', ids);
    if (detailsResult.error) throw detailsResult.error;
    const detailMap = new Map((detailsResult.data || []).map(row => [row.user_id, row]));
    return profiles.map(profile => {
      const details = detailMap.get(profile.user_id);
      const crn = profile.student_number || profile.username;
      return {
        id: `stu-${profile.user_id}`,
        userId: profile.user_id,
        crn,
        authEmail: loginEmail(crn),
        email: details?.contact_email || '',
        password: '',
        mustChangePassword: !details?.profile_completed_at,
        profileComplete: Boolean(details?.profile_completed_at),
        name: profile.display_name || crn,
        phone: details?.phone || '',
        status: profile.active ? 'Active' : 'Inactive',
        createdAt: '',
        enrolledSubjectIds: [],
        priorExamAttempts: []
      };
    });
  }

  async function updateStudentAccount(values) {
    await requireUser();
    const { data, error } = await client().rpc('update_student_account', {
      p_student_user_id: values.userId,
      p_display_name: values.name,
      p_phone: values.phone || '',
      p_contact_email: values.contactEmail || '',
      p_active: values.active !== false
    });
    if (error) throw error;
    return data;
  }

  function mapEnrolment(row) {
    return {
      id: String(row.id),
      studentUserId: row.student_id,
      subjectDbId: Number(row.subject_id),
      active: row.active !== false,
      enrolledAt: row.enrolled_at
    };
  }

  function mapEnrolmentRequest(row) {
    return {
      id: String(row.id),
      studentUserId: row.student_id,
      subjectDbId: Number(row.subject_id),
      status: row.status,
      requestedAt: row.requested_at,
      decidedAt: row.decided_at,
      decidedBy: row.decided_by,
      decisionNote: row.decision_note || ''
    };
  }

  async function listEnrolmentData() {
    await requireUser();
    const [enrolmentsResult, requestsResult] = await Promise.all([
      client()
        .from('subject_enrolments')
        .select('id, student_id, subject_id, active, enrolled_at')
        .order('enrolled_at', { ascending: false }),
      client()
        .from('subject_enrolment_requests')
        .select('id, student_id, subject_id, status, requested_at, decided_at, decided_by, decision_note')
        .order('requested_at', { ascending: false })
    ]);
    if (enrolmentsResult.error) throw enrolmentsResult.error;
    if (requestsResult.error) throw requestsResult.error;
    return {
      enrolments: (enrolmentsResult.data || []).map(mapEnrolment),
      requests: (requestsResult.data || []).map(mapEnrolmentRequest)
    };
  }

  async function requestSubjectEnrolment(subjectDbId) {
    await requireUser();
    const { data, error } = await client().rpc('request_subject_enrolment', {
      p_subject_id: Number(subjectDbId)
    });
    if (error) throw error;
    return data;
  }

  async function cancelSubjectEnrolmentRequest(requestId) {
    await requireUser();
    const { data, error } = await client().rpc('cancel_subject_enrolment_request', {
      p_request_id: Number(requestId)
    });
    if (error) throw error;
    return data;
  }

  async function decideSubjectEnrolmentRequest(requestId, decision, decisionNote = '') {
    await requireUser();
    const { data, error } = await client().rpc('decide_subject_enrolment_request', {
      p_request_id: Number(requestId),
      p_decision: decision,
      p_decision_note: decisionNote || null
    });
    if (error) throw error;
    return data;
  }

  function mapAssessment(row) {
    const questionRows = (row.assessment_questions || []).slice().sort((a, b) => Number(a.position) - Number(b.position));
    const chapterIds = [...new Set(questionRows.map(item => {
      const version = firstRelation(item.question_versions);
      return version?.chapter_id == null ? null : String(version.chapter_id);
    }).filter(Boolean))];
    return {
      id: String(row.public_id),
      dbId: Number(row.id),
      publicId: String(row.public_id),
      subjectId: String(row.subject_id),
      title: row.title,
      instructions: row.instructions || '',
      announcementAt: row.announcement_at,
      releaseAt: row.release_at,
      deadlineAt: row.deadline_at,
      solutionReleaseAt: row.solution_release_at,
      duration: Number(row.duration_minutes),
      marks: Number(row.total_marks),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      chapterIds,
      questionIds: questionRows.map(item => String(item.question_id)),
      questionVersionIds: questionRows.map(item => String(item.question_version_id)),
      assignedStudentIds: (row.assessment_assignments || []).map(item => `stu-${item.student_id}`),
      assignedStudentUserIds: (row.assessment_assignments || []).map(item => item.student_id)
    };
  }

  async function listAssessments(options = {}) {
    await requireUser();
    const teacher = options.teacher === true;
    const columns = teacher
      ? 'id, public_id, subject_id, title, instructions, announcement_at, release_at, deadline_at, solution_release_at, duration_minutes, total_marks, status, created_at, updated_at, assessment_questions(question_id, question_version_id, position, marks_override, question_versions(chapter_id)), assessment_assignments(student_id)'
      : 'id, public_id, subject_id, title, instructions, announcement_at, release_at, deadline_at, solution_release_at, duration_minutes, total_marks, status, created_at, updated_at';
    const { data, error } = await client()
      .from('assessments')
      .select(columns)
      .order('release_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(mapAssessment);
  }

  function mapAssessmentAttemptRow(row) {
    const assessment = firstRelation(row.assessments) || {};
    const marks = row.awarded_marks == null ? null : Number(row.awarded_marks);
    const maxMarks = Number(row.max_marks);
    return {
      id: String(row.public_id),
      dbId: Number(row.id),
      publicId: String(row.public_id),
      assessmentId: assessment.public_id ? String(assessment.public_id) : String(row.assessment_id),
      assessmentDbId: Number(row.assessment_id),
      studentId: `stu-${row.student_id}`,
      studentUserId: row.student_id,
      status: row.status,
      startedAt: row.started_at,
      dueAt: row.due_at,
      submittedAt: row.submitted_at,
      markedAt: row.marked_at,
      markedBy: row.marked_by,
      marks,
      maxMarks,
      percentage: marks == null || !maxMarks ? null : Math.round((marks / maxMarks) * 100),
      finalMarkSource: row.final_mark_source,
      assessmentTitle: assessment.title || '',
      subjectId: assessment.subject_id == null ? '' : String(assessment.subject_id),
      examinerComment: row.examiner_comment || (row.status === 'marked'
        ? 'This attempt has been marked.'
        : row.status === 'in_progress'
          ? 'This attempt is still in progress.'
          : 'Submitted and awaiting marking.')
    };
  }

  async function listAssessmentAttempts() {
    await requireUser();
    // PostgREST/Supabase caps responses per request; fetch every accessible page so
    // teachers see old attempts as well as recent ones when history exceeds 1,000.
    const pageSize = 500;
    const rows = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data: batch, error } = await client()
        .from('attempts')
        .select('id, public_id, assessment_id, student_id, status, started_at, due_at, submitted_at, marked_at, marked_by, examiner_comment, awarded_marks, max_marks, final_mark_source, assessments(public_id, subject_id, title)')
        .order('started_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      rows.push(...(batch || []));
      if (!batch || batch.length < pageSize) break;
    }
    return rows.map(mapAssessmentAttemptRow);
  }

  async function saveAssessment(values) {
    await requireUser();
    const { data, error } = await client().rpc('save_assessment', {
      p_assessment_public_id: values.publicId || null,
      p_subject_id: Number(values.subjectId),
      p_title: String(values.title || '').trim(),
      p_instructions: String(values.instructions || '').trim() || null,
      p_announcement_at: values.announcementAt,
      p_release_at: values.releaseAt,
      p_deadline_at: values.deadlineAt,
      p_solution_release_at: values.solutionReleaseAt || null,
      p_duration_minutes: Number(values.durationMinutes),
      p_status: values.status,
      p_question_ids: (values.questionIds || []).map(Number),
      p_student_ids: values.studentUserIds || []
    });
    if (error) throw error;
    return data;
  }

  function mapAttemptPayload(payload) {
    if (!payload?.attempt || !payload?.assessment) return null;
    const assessment = payload.assessment;
    const attempt = payload.attempt;
    const typeLabels = { mcq: 'MCQ', short: 'Short', case_study: 'Case Study' };
    const difficultyLabels = { easy: 'Basic', moderate: 'Moderate', hard: 'Advanced' };
    return {
      attempt: {
        id: String(attempt.publicId),
        dbId: Number(attempt.id),
        publicId: String(attempt.publicId),
        status: attempt.status,
        startedAt: attempt.startedAt,
        dueAt: attempt.dueAt,
        submittedAt: attempt.submittedAt,
        markedAt: attempt.markedAt,
        markedBy: attempt.markedBy,
        examinerComment: attempt.examinerComment || '',
        marks: attempt.awardedMarks == null ? null : Number(attempt.awardedMarks),
        maxMarks: Number(attempt.maxMarks),
        finalMarkSource: attempt.finalMarkSource || null,
        aiMarkedAt: attempt.aiMarkedAt || null,
        aiReport: attempt.aiReport || null
      },
      assessment: {
        id: String(assessment.publicId),
        dbId: Number(assessment.id),
        publicId: String(assessment.publicId),
        subjectId: String(assessment.subjectId),
        title: assessment.title,
        instructions: assessment.instructions || '',
        releaseAt: assessment.releaseAt,
        deadlineAt: assessment.deadlineAt,
        solutionReleaseAt: assessment.solutionReleaseAt,
        duration: Number(assessment.durationMinutes),
        marks: Number(assessment.totalMarks),
        status: assessment.status
      },
      questions: (payload.questions || []).map(question => ({
        id: String(question.versionId),
        versionId: Number(question.versionId),
        questionId: Number(question.questionId),
        externalId: question.externalId,
        subjectId: String(assessment.subjectId),
        chapterId: String(question.chapterId),
        title: question.topic,
        type: typeLabels[question.questionType] || question.questionType,
        text: question.questionText,
        scenario: question.scenario || '',
        difficulty: difficultyLabels[question.difficulty] || question.difficulty,
        marks: Number(question.marks),
        suggestedMinutes: Number(question.suggestedMinutes),
        position: Number(question.position),
        options: (question.options || []).map(option => ({ key: option.key, text: option.text })),
        requirements: (question.requirements || []).map(item => ({
          label: item.label, text: item.text, marks: Number(item.marks), position: Number(item.position)
        })),
        solution: question.solution ? {
          correctOption: question.solution.correctOption || null,
          suggestedAnswer: question.solution.suggestedAnswer || '',
          markingScheme: question.solution.markingScheme || ''
        } : null
      })),
      answers: (payload.answers || []).map(answer => ({
        questionVersionId: String(answer.questionVersionId),
        selectedOption: answer.selectedOption,
        textAnswer: answer.textAnswer || '',
        autoAwardedMarks: answer.autoAwardedMarks == null ? null : Number(answer.autoAwardedMarks),
        teacherAwardedMarks: answer.teacherAwardedMarks == null ? null : Number(answer.teacherAwardedMarks),
        teacherFeedback: answer.teacherFeedback || '',
        aiAwardedMarks: answer.aiAwardedMarks == null ? null : Number(answer.aiAwardedMarks),
        aiFeedback: answer.aiFeedback || '',
        aiStrengths: Array.isArray(answer.aiStrengths) ? answer.aiStrengths : [],
        aiImprovements: Array.isArray(answer.aiImprovements) ? answer.aiImprovements : [],
        aiReviewRequired: Boolean(answer.aiReviewRequired),
        aiConfidence: answer.aiConfidence == null ? null : Number(answer.aiConfidence),
        lockedAt: answer.lockedAt,
        updatedAt: answer.updatedAt
      })),
      files: (payload.files || []).map(file => ({
        id: Number(file.id),
        questionVersionId: String(file.questionVersionId),
        originalName: file.originalName || 'Uploaded answer page',
        contentType: file.contentType,
        sizeBytes: Number(file.sizeBytes),
        processingStatus: file.processingStatus || 'pending',
        createdAt: file.createdAt,
        processedAt: file.processedAt || null,
        deletedAt: file.deletedAt || null
      }))
    };
  }

  async function startAssessmentAttempt(assessmentPublicId) {
    await requireUser();
    const { data, error } = await client().rpc('start_assessment_attempt', {
      p_assessment_public_id: assessmentPublicId
    });
    if (error) throw error;
    return mapAttemptPayload(data);
  }

  async function saveAttemptAnswer(values) {
    await requireUser();
    const { data, error } = await client().rpc('save_attempt_answer', {
      p_attempt_public_id: values.attemptPublicId,
      p_question_version_id: Number(values.questionVersionId),
      p_selected_option: values.selectedOption || null,
      p_text_answer: values.textAnswer == null ? null : String(values.textAnswer)
    });
    if (error) throw error;
    return data;
  }

  async function uploadAttemptFile(values) {
    const user = await requireUser();
    const originalFile = values.file;
    // Compress in the student's browser, before transferring any file bytes.
    const optimized = window.MAM_UPLOADS
      ? await window.MAM_UPLOADS.optimizeAnswerPage(originalFile)
      : { file: originalFile, compressed: false, savedBytes: 0, originalBytes: originalFile?.size || 0 };
    const file = optimized.file;
    if (window.MAM_UPLOADS && values.existingAttemptBytes != null) {
      window.MAM_UPLOADS.checkAllowance(Number(values.existingAttemptBytes), Number(file.size));
    }
    const allowed = {
      'application/pdf': 'pdf',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp'
    };
    const extension = allowed[file?.type];
    if (!extension) throw new Error('Choose a PDF, JPEG, PNG or WebP answer page.');
    if (!file.size || file.size > 10485760) throw new Error('Each uploaded answer file must be 10 MB or smaller.');
    const attemptPublicId = String(values.attemptPublicId || '');
    const questionVersionId = Number(values.questionVersionId);
    const storagePath = `${user.id}/${attemptPublicId}/${questionVersionId}/${crypto.randomUUID()}.${extension}`;
    const uploaded = await client().storage.from('attempt-files').upload(storagePath, file, {
      contentType: file.type,
      cacheControl: '0',
      upsert: false
    });
    if (uploaded.error) throw uploaded.error;
    try {
      const registered = await client().rpc('register_attempt_file', {
        p_attempt_public_id: attemptPublicId,
        p_question_version_id: questionVersionId,
        p_storage_path: storagePath,
        p_original_name: String(originalFile.name || `answer-page.${extension}`).slice(0, 255)
      });
      if (registered.error) throw registered.error;
      const item = registered.data;
      return {
        id: Number(item.id),
        questionVersionId: String(item.questionVersionId),
        originalName: item.originalName,
        contentType: item.contentType,
        sizeBytes: Number(item.sizeBytes),
        wasCompressed: Boolean(optimized.compressed),
        originalBytes: Number(optimized.originalBytes),
        savedBytes: Number(optimized.savedBytes || 0),
        processingStatus: item.processingStatus,
        createdAt: item.createdAt,
        processedAt: null,
        deletedAt: null
      };
    } catch (error) {
      await client().storage.from('attempt-files').remove([storagePath]);
      throw error;
    }
  }

  async function removeAttemptFile(fileId) {
    await requireUser();
    const lookup = await client()
      .from('attempt_files')
      .select('id, storage_path')
      .eq('id', Number(fileId))
      .single();
    if (lookup.error) throw lookup.error;
    const removal = await client().storage.from('attempt-files').remove([lookup.data.storage_path]);
    if (removal.error) throw removal.error;
    const confirmed = await client().rpc('mark_attempt_file_deleted', { p_file_id: Number(fileId) });
    if (confirmed.error) throw confirmed.error;
  }

  async function getAttemptFileUrl(fileId) {
    await requireUser();
    const lookup = await client()
      .from('attempt_files')
      .select('storage_path, deleted_at')
      .eq('id', Number(fileId))
      .single();
    if (lookup.error) throw lookup.error;
    if (lookup.data.deleted_at) throw new Error('This uploaded page has been securely removed after processing.');
    const signed = await client().storage.from('attempt-files').createSignedUrl(lookup.data.storage_path, 120);
    if (signed.error) throw signed.error;
    return signed.data.signedUrl;
  }

  async function requestAiAttemptMarking(attemptPublicId) {
    await requireUser();
    const { data, error } = await client().functions.invoke('mark-attempt', {
      body: { attemptPublicId }
    });
    if (error) {
      let payload = null;
      try {
        if (error.context && typeof error.context.json === 'function') payload = await error.context.json();
      } catch (_) {}
      throw new Error(payload?.error || error.message || 'AI marking could not be completed.');
    }
    if (!data?.attemptPayload) throw new Error(data?.error || 'AI marking returned no report.');
    return {
      payload: mapAttemptPayload(data.attemptPayload),
      cleanupWarning: data.cleanupWarning || ''
    };
  }

  async function submitAttempt(attemptPublicId) {
    await requireUser();
    const { data, error } = await client().rpc('submit_attempt', {
      p_attempt_public_id: attemptPublicId
    });
    if (error) throw error;
    return mapAttemptPayload(data);
  }

  async function finalizeAttemptMarking(values) {
    await requireUser();
    const { data, error } = await client().rpc('finalize_attempt_marking', {
      p_attempt_public_id: values.attemptPublicId,
      p_question_version_ids: (values.questionVersionIds || []).map(Number),
      p_marks: (values.marks || []).map(Number),
      p_feedback: (values.feedback || []).map(item => String(item || '')),
      p_examiner_comment: String(values.examinerComment || '').trim() || null
    });
    if (error) throw error;
    return mapAttemptPayload(data);
  }

  async function getAssessmentAttempt(attemptPublicId) {
    await requireUser();
    const { data, error } = await client().rpc('get_assessment_attempt', {
      p_attempt_public_id: attemptPublicId
    });
    if (error) throw error;
    return mapAttemptPayload(data);
  }

  window.MAM_SUPABASE = {
    configured,
    ping,
    signInStudent,
    signInTeacher,
    signOut,
    updatePassword,
    getSession,
    getMyProfile,
    getCatalogSubjects,
    getAcademicCatalog,
    saveSubject,
    deleteSubject,
    saveChapter,
    deleteChapter,
    getQuestions,
    importQuestionBank,
    completeStudentOnboarding,
    updateMyProfile,
    createStudentAccount,
    listStudents,
    updateStudentAccount,
    listEnrolmentData,
    requestSubjectEnrolment,
    cancelSubjectEnrolmentRequest,
    decideSubjectEnrolmentRequest,
    listAssessments,
    listAssessmentAttempts,
    saveAssessment,
    startAssessmentAttempt,
    saveAttemptAnswer,
    uploadAttemptFile,
    removeAttemptFile,
    getAttemptFileUrl,
    submitAttempt,
    requestAiAttemptMarking,
    finalizeAttemptMarking,
    getAssessmentAttempt
  };

  if (configured()) ping();
})();
