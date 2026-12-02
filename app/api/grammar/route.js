import { getLessons } from "@/lib/content";
import { saveGrammar } from "@/lib/db";
import { withUser } from "@/lib/session";
export const dynamic = "force-dynamic";

// GET: all grammar lessons (?index=1: only id, step, title, tags and whether it is written yet, for links from other pages)
export const GET = withUser(async (req) => {
  const lessons = await getLessons();
  if (new URL(req.url).searchParams.get("index")) return Response.json({ lessons: lessons.map(({ id, step, title, tags, level, practice }) => ({ id, step, title, tags, level, ready: practice.length > 0 })) });
  return Response.json({ lessons });
});

// POST {id, right, total, mode: check|review, day}: saves one lesson's practice result, returns the step's progress
export const POST = withUser(async (req, user) => {
  const { id, right, total, mode, day } = await req.json();
  const l = (await getLessons()).find(x => x.id === id);
  const n = Number(total), r = Number(right);
  if (!l || !["check", "review"].includes(mode) || !(n >= 1 && n <= 50) || !(r >= 0 && r <= n) || !/^\d{4}-\d{2}-\d{2}$/.test(day || ""))
    return Response.json({ error: "bad request" }, { status: 400 });
  return Response.json({ p: await saveGrammar(user.id, id, { right: Math.floor(r), total: Math.floor(n), mode, day }) });
});
