import { saveReview } from "@/lib/db";
import { withUser } from "@/lib/session";
// One flashcard grade. The server works out the new schedule from the card it has stored, so a phone or tab
// that still holds old card data can't push an out-of-date schedule over a newer one.
export const POST = withUser(async (req, user) => {
  const { id, g, day, pts } = await req.json();
  if (!id || ![0, 1, 2, 3].includes(g) || !/^\d{4}-\d\d-\d\d$/.test(day || "")) return Response.json({ error: "id, grade (0-3) and day required" }, { status: 400 });
  const card = await saveReview(user.id, id, g, { day, pts: Math.max(0, Math.min(20, +pts || 0)) });
  return Response.json({ ok: true, card });
});
