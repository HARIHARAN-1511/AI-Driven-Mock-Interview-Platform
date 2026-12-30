import type { NextApiRequest, NextApiResponse } from "next";

export default function handler(_req: NextApiRequest, res: NextApiResponse) {
  res.status(429).json({
    error: "Rate limit reached. Please try again tomorrow.",
  });
}
