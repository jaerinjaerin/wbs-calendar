import { headers } from 'next/headers';
import { db } from '@/lib/server/db';
import { clientIp, isAllowed } from '@/lib/server/rateLimit';
import { tokenOk } from '@/lib/exportAuth';

export const dynamic = 'force-dynamic';

// Read-only snapshot for worklog: projects, wbs_nodes, tasks (assignee as a name).
// Never selects admin_password_hash / pin_hash / user ids.
export async function GET(req: Request) {
  const ip = clientIp(headers().get('x-forwarded-for'));
  if (!(await isAllowed((args) => db.rpc('hit_rate_limit', args), 'auth', ip))) {
    return new Response('Too many requests', { status: 429 });
  }

  if (!tokenOk(req.headers.get('authorization'), process.env.EXPORT_TOKEN)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const [projects, nodes, users] = await Promise.all([
    db.from('projects').select('id, name').order('created_at'),
    db.from('wbs_nodes').select('id, project_id, parent_id, name, sort_order, color, depth'),
    db.from('users').select('id, name'),
  ]);
  const err = projects.error ?? nodes.error ?? users.error;
  if (err) return new Response('DB error', { status: 500 });

  // PostgREST caps a response at 1000 rows, so page through tasks
  const tasks: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('tasks')
      .select('id, wbs_node_id, name, start_date, end_date, assignee_id, status, memo, url, priority, is_milestone')
      .order('id')
      .range(from, from + 999);
    if (error) return new Response('DB error', { status: 500 });
    tasks.push(...data);
    if (data.length < 1000) break;
  }

  const userName = new Map((users.data ?? []).map((u) => [u.id, u.name]));
  return Response.json({
    projects: projects.data,
    wbs_nodes: nodes.data,
    tasks: tasks.map(({ assignee_id, ...t }) => ({ ...t, assignee: userName.get(assignee_id as string) ?? null })),
  });
}
