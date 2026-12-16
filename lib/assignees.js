// Várias pessoas na mesma tarefa. `tasks.member_id` é a pessoa principal (a faixa onde o cartão nasceu);
// as outras ficam em `task_assignees`. O cartão aparece na faixa de cada uma, com um só estado para todas.

const placeholders = (arr) => arr.map(() => '?').join(',');

/** Todas as pessoas da tarefa, a principal primeiro. */
export function assigneeIds(db, task) {
  const extras = db.prepare('SELECT member_id FROM task_assignees WHERE task_id = ? ORDER BY rowid').all(task.id).map((r) => r.member_id);
  return [task.member_id, ...extras];
}

/** As pessoas de várias tarefas de uma vez: Map(taskId → [ids]) sem a principal (a principal vem na própria tarefa). */
export function extrasMap(db, taskIds) {
  const out = new Map();
  if (!taskIds.length) return out;
  for (const r of db.prepare(`SELECT task_id, member_id FROM task_assignees WHERE task_id IN (${placeholders(taskIds)}) ORDER BY rowid`).all(...taskIds)) {
    if (!out.has(r.task_id)) out.set(r.task_id, []);
    out.get(r.task_id).push(r.member_id);
  }
  return out;
}

/** Grava as pessoas da tarefa: a principal em `tasks` e as restantes em `task_assignees`. */
export function setAssignees(db, taskId, primaryId, ids) {
  db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(taskId);
  const ins = db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, member_id) VALUES (?, ?)');
  for (const mid of ids) if (mid !== primaryId) ins.run(taskId, mid);
}

export const unique = (ids) => [...new Set(ids)];
