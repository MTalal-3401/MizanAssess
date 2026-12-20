/* MizanAssess handwritten-answer transcription policy.
 * Ensures uploaded paper answers are transcribed before the existing AI marker runs.
 */
(function () {
  const service = window.MAM_SUPABASE;
  if (!service || typeof service.requestAiAttemptMarking !== 'function') return;

  const originalRequestAiAttemptMarking = service.requestAiAttemptMarking.bind(service);

  async function invokeTranscription(attemptPublicId) {
    if (!window.supabaseClient) throw new Error('The transcription service is unavailable.');
    const { data, error } = await window.supabaseClient.functions.invoke('transcribe-attempt', {
      body: { attemptPublicId }
    });
    if (error) {
      let payload = null;
      try {
        if (error.context && typeof error.context.json === 'function') payload = await error.context.json();
      } catch (_) {}
      throw new Error(payload?.error || error.message || 'The handwritten answer could not be transcribed.');
    }
    if (data?.error) throw new Error(data.error);
    return data || { transcribed: 0, skipped: true };
  }

  service.requestAiAttemptMarking = async function (attemptPublicId) {
    await invokeTranscription(attemptPublicId);
    return originalRequestAiAttemptMarking(attemptPublicId);
  };
})();
