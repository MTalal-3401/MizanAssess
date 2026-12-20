/* MizanAssess reassessment service policy.
 * Adds student-requested teacher reassessment metadata without weakening the
 * existing attempt and marking service trust boundaries.
 */
(function () {
  const service = window.MAM_SUPABASE;
  if (!service || !window.supabaseClient) return;

  const originalListAssessmentAttempts = service.listAssessmentAttempts;
  const originalGetAssessmentAttempt = service.getAssessmentAttempt;
  const originalFinalizeAttemptMarking = service.finalizeAttemptMarking;

  function applyMeta(target, row) {
    if (!target) return target;
    target.reassessmentStatus = row?.reassessment_status || null;
    target.reassessmentRequestedAt = row?.reassessment_requested_at || null;
    target.reassessmentReason = row?.reassessment_reason || '';
    target.reassessmentCompletedAt = row?.reassessment_completed_at || null;
    target.reassessmentCompletedBy = row?.reassessment_completed_by || null;
    return target;
  }

  async function loadAttemptMeta(publicId) {
    const { data, error } = await window.supabaseClient
      .from('attempts')
      .select('public_id, reassessment_status, reassessment_requested_at, reassessment_reason, reassessment_completed_at, reassessment_completed_by')
      .eq('public_id', String(publicId))
      .single();
    if (error) throw error;
    return data;
  }

  service.listAssessmentAttempts = async function () {
    const attempts = await originalListAssessmentAttempts();
    if (!attempts?.length) return attempts || [];
    const ids = attempts.map(item => String(item.publicId || item.id));
    const { data, error } = await window.supabaseClient
      .from('attempts')
      .select('public_id, reassessment_status, reassessment_requested_at, reassessment_reason, reassessment_completed_at, reassessment_completed_by')
      .in('public_id', ids);
    if (error) throw error;
    const meta = new Map((data || []).map(row => [String(row.public_id), row]));
    return attempts.map(item => applyMeta(item, meta.get(String(item.publicId || item.id))));
  };

  service.getAssessmentAttempt = async function (attemptPublicId) {
    const payload = await originalGetAssessmentAttempt(attemptPublicId);
    if (!payload?.attempt) return payload;
    const meta = await loadAttemptMeta(payload.attempt.publicId || attemptPublicId);
    applyMeta(payload.attempt, meta);
    return payload;
  };

  service.requestAttemptReassessment = async function (attemptPublicId, reason = '') {
    const { data, error } = await window.supabaseClient.rpc('request_attempt_reassessment', {
      p_attempt_public_id: attemptPublicId,
      p_reason: String(reason || '').trim() || null,
    });
    if (error) throw error;
    return {
      status: data?.status || 'pending',
      requestedAt: data?.requestedAt || null,
      reason: data?.reason || '',
      completedAt: data?.completedAt || null,
      completedBy: data?.completedBy || null,
    };
  };

  service.finalizeAttemptMarking = async function (values) {
    await originalFinalizeAttemptMarking(values);
    return service.getAssessmentAttempt(values.attemptPublicId);
  };
})();
