import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

// يسمح للفانكشن تاخد وقت أطول (تحليل + ٣ صور)
export const maxDuration = 60;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const CF_ACCOUNT_ID = process.env.CF_ACCOUNT_ID;
const CF_API_TOKEN = process.env.CF_API_TOKEN;

// (أ) توليد صورة من Cloudflare Workers AI (flux-1-schnell) — مجاني وبدون علامة مائية
async function cloudflareImage(prompt: string): Promise<string | null> {
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN) {
    console.error("Cloudflare env vars are missing");
    return null;
  }
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${CF_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt, steps: 4 }),
      }
    );

    if (!res.ok) {
      console.error("Cloudflare image failed:", res.status, await res.text());
      return null;
    }

    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      const json: any = await res.json();
      const b64 = json?.result?.image;
      if (!b64) {
        console.error("Cloudflare: no image in response", json?.errors);
        return null;
      }
      return `data:image/png;base64,${b64}`;
    }

    const buf = Buffer.from(await res.arrayBuffer());
    return `data:image/png;base64,${buf.toString("base64")}`;
  } catch (err) {
    console.error("Cloudflare image error:", err);
    return null;
  }
}

// (ب) البديل الأخير: pollinations — شغال من غير مفتاح، بس بحد صورة كل ٤٥ ثانية لكل IP
function pollinationsImage(prompt: string, index: number) {
  const encoded = encodeURIComponent(prompt);
  return `https://image.pollinations.ai/prompt/${encoded}?width=800&height=600&nologo=true&seed=${Math.floor(
    Math.random() * 1000000
  ) + index}`;
}

export async function POST(req: Request) {
  try {
    // (١) تحقق من نوع الطلب قبل قراءة الفورم
    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Send multipart/form-data with an image file field" },
        { status: 400 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("image");

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No image uploaded" }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const base64Image = Buffer.from(bytes).toString("base64");

    // (٢) تحليل الصورة واقتراح ٣ مشاريع
    const analysisResponse = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        {
          inlineData: {
            data: base64Image,
            mimeType: file.type,
          },
        },
        "Analyze this old, broken, or forgotten object. Invent 3 creative, practical DIY upcycling projects made specifically for this exact piece.",
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            objectName: { type: Type.STRING },
            projects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  difficulty: { type: Type.STRING },
                  timeEstimate: { type: Type.STRING },
                  description: { type: Type.STRING },
                  imagePrompt: { type: Type.STRING },
                  materials: { type: Type.ARRAY, items: { type: Type.STRING } },
                  steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  "title",
                  "difficulty",
                  "timeEstimate",
                  "description",
                  "imagePrompt",
                  "materials",
                  "steps",
                ],
              },
            },
          },
          required: ["objectName", "projects"],
        },
      },
    });

    const data = JSON.parse(analysisResponse.text!);

    // (٣) توليد الصور التخيلية — Cloudflare الأول، وpollinations لو فشل
    const projectsWithImages = await Promise.all(
      data.projects.map(async (project: any, index: number) => {
        const fullPrompt = `Studio product photography of this finished DIY upcycled project in a bright modern home: ${project.imagePrompt}`;

        const cfImage = await cloudflareImage(fullPrompt);
        if (cfImage) {
          return { ...project, previewImage: cfImage };
        }

        console.error(`Cloudflare failed for project ${index}, using pollinations`);
        return {
          ...project,
          previewImage: pollinationsImage(project.imagePrompt, index),
        };
      })
    );

    return NextResponse.json({
      objectName: data.objectName,
      projects: projectsWithImages,
    });
  } catch (error: any) {
    console.error("Error:", error?.message || error);
    return NextResponse.json(
      { error: "Failed to process image. Please try again." },
      { status: 500 }
    );
  }
}
