/* Canonical attempt schema and selectors shared by the Express integration.
 * Scoring and eligibility are supplied by the existing game engine.
 */
(function(root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.Page302Attempt = factory();
})(typeof globalThis === 'object' ? globalThis : this, function() {
    'use strict';
    const SCHEMA_VERSION = 2;
    const EXPRESS_SLOTS = Object.freeze(['GK1', 'DF1', 'DF2', 'MD1', 'MD2', 'AT1']);
    const FORMATIONS = Object.freeze(['4-4-2', '4-3-3', '5-4-1', '4-5-1']);
    const copy = value => JSON.parse(JSON.stringify(value));
    function requireValue(condition, message) {
        if (!condition) throw new Error(message);
    }
    function getFullSlots(attempt) {
        requireValue(FORMATIONS.includes(attempt.fullFormation), 'Unsupported formation');
        const [df, md, at] = attempt.fullFormation.split('-').map(Number);
        return [['GK', 1], ['DF', df], ['MD', md], ['AT', at], ['MAN', 1]]
            .flatMap(([position, count]) => Array.from({length:count}, (_, i) => position + (i + 1)));
    }
    function getExpressSlots() { return EXPRESS_SLOTS.slice(); }
    function slotsFor(attempt, mode) {
        requireValue(mode === 'express' || mode === 'full', 'Choose a mode');
        return mode === 'express' ? getExpressSlots() : getFullSlots(attempt);
    }
    function createAttempt({puzzleId, signature, fullFormation, attemptId}) {
        requireValue([puzzleId, signature, attemptId].every(v => typeof v === 'string' && v.length), 'Missing attempt identity');
        const attempt = {schemaVersion:SCHEMA_VERSION, puzzleId, signature, attemptId,
            activeMode:null, fullFormation, answersBySlotId:{}, answerOrder:[],
            guesses:0, submittedAt:null, submission:null, revision:0};
        getFullSlots(attempt);
        return attempt;
    }
    function validateAttempt(attempt) {
        requireValue(attempt?.schemaVersion === SCHEMA_VERSION, 'Unsupported save version');
        requireValue([attempt.puzzleId, attempt.signature, attempt.attemptId].every(v => typeof v === 'string' && v.length), 'Missing attempt identity');
        requireValue([null, 'express', 'full'].includes(attempt.activeMode), 'Invalid mode');
        requireValue(Number.isSafeInteger(attempt.revision) && attempt.revision >= 0, 'Invalid revision');
        requireValue(Number.isSafeInteger(attempt.guesses) && attempt.guesses >= 0, 'Invalid guesses');
        requireValue(attempt.answersBySlotId && Array.isArray(attempt.answerOrder), 'Invalid answers');
        const slots = getFullSlots(attempt), keys = Object.keys(attempt.answersBySlotId);
        requireValue(new Set(attempt.answerOrder).size === keys.length &&
            attempt.answerOrder.length === keys.length &&
            attempt.answerOrder.every(id => keys.includes(id)), 'Invalid answer order');
        const people = new Set();
        for (const id of keys) {
            const answer = attempt.answersBySlotId[id];
            requireValue(slots.includes(id) && answer && answer.slotId === id &&
                answer.position === id.replace(/\d+$/, '') &&
                typeof answer.personId === 'string' && answer.personId.length &&
                typeof answer.name === 'string' && answer.name.length &&
                typeof answer.club === 'string' && answer.club.length, 'Invalid answer');
            // Existing rules prohibit the same person as player and manager.
            const identity = answer.personId.replace(/^(player|manager):/, '');
            requireValue(!people.has(identity), 'Duplicate person');
            people.add(identity);
        }
        requireValue(attempt.guesses >= keys.length, 'Invalid guesses');
        return attempt;
    }
    function getVisibleAnswers(attempt, mode) {
        return slotsFor(attempt, mode).filter(id => attempt.answersBySlotId[id])
            .map(id => copy(attempt.answersBySlotId[id]));
    }
    function orderedAnswers(attempt, mode) {
        validateAttempt(attempt);
        const slots = new Set(slotsFor(attempt, mode));
        return attempt.answerOrder.filter(id => slots.has(id)).map(id => copy(attempt.answersBySlotId[id]));
    }
    // replayScore must revalidate and replay using current pack rules. Never sum
    // cached Full points or introduce a second rarity/multiplier table here.
    function getScore(attempt, mode, replayScore) {
        requireValue(typeof replayScore === 'function', 'Shared score engine required');
        const score = replayScore(orderedAnswers(attempt, mode), {
            puzzleId:attempt.puzzleId, signature:attempt.signature, formation:attempt.fullFormation
        });
        requireValue(Number.isSafeInteger(score) && score >= 0, 'Invalid engine score');
        return score;
    }
    function complete(attempt, mode) {
        validateAttempt(attempt);
        return slotsFor(attempt, mode).every(id => !!attempt.answersBySlotId[id]);
    }
    function isExpressComplete(attempt) { return complete(attempt, 'express'); }
    function isFullComplete(attempt) { return complete(attempt, 'full'); }
    function canSubmitLeaderboard(attempt) {
        if(attempt.activeMode==='express')return isExpressComplete(attempt)&&!attempt.completed?.express?.receipt;
        return attempt.activeMode === 'full' && !attempt.submittedAt &&
            !attempt.submission && isFullComplete(attempt);
    }
    function edit(attempt, expectedRevision, puzzleId, mutate) {
        validateAttempt(attempt);
        requireValue(attempt.puzzleId === puzzleId, 'Puzzle changed');
        requireValue(attempt.revision === expectedRevision, 'Stale attempt revision');
        const next = copy(attempt);
        mutate(next);
        next.revision++;
        return validateAttempt(next);
    }
    function setMode(attempt, mode, expectedRevision, puzzleId) {
        slotsFor(attempt, mode);
        return edit(attempt, expectedRevision, puzzleId, next => { next.activeMode = mode; });
    }
    function setFormation(attempt, formation, expectedRevision, puzzleId) {
        requireValue(!attempt.submittedAt && !attempt.submission, 'Submitted attempt is locked');
        return edit(attempt, expectedRevision, puzzleId, next => {
            next.fullFormation = formation;
            const slots = getFullSlots(next);
            requireValue(Object.keys(next.answersBySlotId).every(id => slots.includes(id)),
                'Formation conflicts with accepted answers');
        });
    }
    // Migration is transactional: callers retain the original save on failure.
    // resolvePick must use current eligibility and canonical identity rules.
    function migrateLegacy(record, context, resolvePick) {
        requireValue(typeof resolvePick === 'function', 'Shared validation required');
        requireValue(record?.version === 1 && record.pack === context.puzzleId &&
            record.signature === context.signature && record.formation === context.fullFormation,
            'Legacy save does not match puzzle');
        requireValue(Array.isArray(record.picks) && record.picks.length <= 12 &&
            Number.isSafeInteger(record.guesses) && record.guesses >= record.picks.length &&
            record.guesses <= 1000000 && Number.isSafeInteger(record.score) && record.score >= 0,
            'Invalid legacy save');
        const attempt = createAttempt(context);
        const slots = getFullSlots(attempt);
        // Legacy roster has a blank separator at array index 11; manager is 12.
        const legacySlots = [...slots.slice(0, 11), null, 'MAN1'];
        for (const pick of record.picks) {
            requireValue(pick && ['GK', 'DF', 'MD', 'AT', 'MAN'].includes(pick.position), 'Invalid legacy pick');
            const id = pick.slot === undefined
                ? slots.find(id => id.replace(/\d+$/, '') === pick.position && !attempt.answersBySlotId[id])
                : Number.isInteger(pick.slot) ? legacySlots[pick.slot] : null;
            requireValue(id && id.replace(/\d+$/, '') === pick.position &&
                !attempt.answersBySlotId[id], 'Invalid legacy slot');
            const resolved = resolvePick(copy(pick));
            requireValue(resolved && resolved.name === pick.name && resolved.position === pick.position,
                'Legacy answer rejected');
            attempt.answersBySlotId[id] = {...copy(resolved), slotId:id, club:pick.club, acceptedAt:pick.acceptedAt || null};
            attempt.answerOrder.push(id);
        }
        attempt.guesses = record.guesses;
        // Keep the request identity for later receipt verification, never mark a
        // local saved:true flag as a verified backend receipt.
        attempt.submission = record.attempt ? copy(record.attempt) : null;
        if (attempt.submission) { attempt.submission.saved = false; attempt.submission.saving = false; }
        return validateAttempt(attempt);
    }
    return {SCHEMA_VERSION, createAttempt, validateAttempt, getFullSlots, getExpressSlots,
        getVisibleAnswers, orderedAnswers, getScore, isExpressComplete, isFullComplete,
        canSubmitLeaderboard, setMode, setFormation, migrateLegacy};
});
