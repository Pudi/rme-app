import { authed, json } from '@/lib/http';
import { userView } from '@/lib/auth';

export const GET = authed(async (req, { user }) => json({ user: userView(user) }));
