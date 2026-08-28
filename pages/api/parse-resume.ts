import type { NextApiRequest, NextApiResponse } from "next";
import formidable from "formidable";
import fs from "fs";

export const config = {
  api: {
    bodyParser: false,
  },
};

function parseForm(
  req: NextApiRequest
): Promise<{ fields: formidable.Fields; files: formidable.Files }> {
  const form = formidable({ maxFileSize: 10 * 1024 * 1024 });
  return new Promise((resolve, reject) => {
    form.parse(req, (err, fields, files) => {
      if (err) reject(err);
      else resolve({ fields, files });
    });
  });
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") return res.status(405).end();

  try {
    // Parse the incoming multipart form data
    const { fields, files } = await parseForm(req);

    const fileArr = files.file;
    const file = Array.isArray(fileArr) ? fileArr[0] : fileArr;
    if (!file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    // Read the file and forward to backend
    const fileBuffer = fs.readFileSync(file.filepath);
    const blob = new Blob([fileBuffer], {
      type: file.mimetype || "application/pdf",
    });

    const formData = new FormData();
    formData.append(
      "file",
      blob,
      file.originalFilename || "resume.pdf"
    );

    const response = await fetch("http://127.0.0.1:8000/parse-resume", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Backend parse-resume error:", response.status, errText);
      return res.status(response.status).json({ error: errText });
    }

    const data = await response.json();
    res.status(200).json(data);
  } catch (e: any) {
    console.error("Parse resume proxy error:", e);
    res.status(500).json({ error: e.message });
  }
}
