const fs = require('fs');
const assert = require('assert');

const js = fs.readFileSync('assets/js/teacher-ai-marking-review-ui.js', 'utf8');

assert(js.includes('Number(item.dbId)'), 'AI-marking metadata lookup must use the numeric attempt dbId');
assert(js.includes("byId.get(String(item.dbId))"), 'AI-marking metadata must be merged back using dbId');
assert(!js.includes('Number(item.id)).filter(Number.isFinite)'), 'public UUID attempt ids must not be coerced to numeric database ids');
assert(js.includes("select('id, ai_marked_at')"), 'AI history retrieves only the proposal timestamp, never the private draft body');
assert(!js.includes('AI-marked student attempts'), 'Redundant AI-marked student attempts section must be removed.');
assert(js.includes('renderTeacherAttemptWithAiQualityBanner'), 'Individual teacher AI review detail must remain available.');

console.log('Teacher AI marking history contract passed.');
