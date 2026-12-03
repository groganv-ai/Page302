// One publication pool, independent competitive rankings for each game mode.
const modeOf = row => row.game_mode || JSON.parse(row.payload).gameMode || 'full';
function publishResults(rows, receipt) {
  const counts = new Map(), fullCount = rows.filter(row => modeOf(row) === 'full').length;
  const squads = new Map(rows.map(row => [row.id, JSON.parse(row.payload).answers]));
  for (const answers of squads.values()) {
    for (const id of new Set(answers.map(answer => answer.personId))) counts.set(id, (counts.get(id) || 0) + 1);
  }
  const results = [];
  for (const gameMode of ['full', 'express']) {
    const group = rows.filter(row => modeOf(row) === gameMode)
      .sort((a,b) => b.score-a.score || a.guesses-b.guesses || a.id-b.id);
    let rank = 0;
    group.forEach((row, index) => {
      if (!index || row.score !== group[index-1].score || row.guesses !== group[index-1].guesses) rank = index + 1;
      const answers = squads.get(row.id).map(answer => ({...answer,
        rarity:answer.rarity || null, clubTier:answer.clubTier ?? null,
        percentage:100 * counts.get(answer.personId) / (answer.position === 'MAN' ? fullCount : rows.length)}));
      results.push({...receipt(row), gameMode, rank, answers,
        rarityScore:answers.reduce((sum, answer) => sum + answer.percentage, 0) / answers.length});
    });
  }
  return results;
}
function selectMode(snapshot, gameMode = 'full') {
  if (!['full','express'].includes(gameMode)) throw Object.assign(new Error('Invalid game mode'), {status:400});
  const results = snapshot.results.filter(row => (row.gameMode || 'full') === gameMode);
  return {...snapshot, gameMode, combinedSubmissions:snapshot.totalSubmissions,
    totalSubmissions:results.length, results};
}
module.exports = {publishResults, selectMode};
