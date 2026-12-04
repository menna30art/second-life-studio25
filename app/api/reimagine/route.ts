import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function getRealPhotoBase64(searchQuery: string): Promise<string | null> {
  try {
    // البحث عن صور حقيقية عبر DuckDuckGo / Bing thumbnail سريع ومفتوح دائماً
    const url = `https://bing.net{encodeURIComponent(
      searchQuery + " diy craft decor aesthetic"
    )}&w=800&h=600&c=7&rs=1&p=0`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    const base64 = Buffer.from(buffer).toString("base64");
    const mime = res.headers.get("content-type") || "image/jpeg";

    if (base64.length > 1500) {
      return `data:${mime};base64,${base64}`;
    }
    return null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("image") as File;

    if (!file) {
      return NextResponse.json({ error: "No image uploaded" }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const base64Image = Buffer.from(bytes).toString("base64");

    const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
    let analysisResponse = null;

    for (const modelName of models) {
      try {
        analysisResponse = await ai.models.generateContent({
          model: modelName,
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
                      imagePrompt: {
                        type: Type.STRING,
                        description: "3 to 4 clear English words describing the finished upcycled product (e.g., glass jar succulent planter, hanging pendant lamp, velvet throw pillow)",
                      },
                      materials: { type: Type.ARRAY, items: { type: Type.STRING } },
                      steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ["title", "difficulty", "timeEstimate", "description", "imagePrompt", "materials", "steps"],
                  },
                },
              },
              required: ["objectName", "projects"],
            },
          },
        });
        if (analysisResponse) break;
      } catch {
        continue;
      }
    }

    if (!analysisResponse) {
      return NextResponse.json({ error: "AI is temporarily busy, please try again." }, { status: 503 });
    }

    const data = JSON.parse(analysisResponse.text!);

    const projectsWithImages = await Promise.all(
      data.projects.map(async (project: any) => {
        const photo =
          (await getRealPhotoBase64(project.imagePrompt)) ||
          (await getRealPhotoBase64(project.title));

        return {
          ...project,
          previewImage: photo,
        };
      })
    );

    return NextResponse.json({
      objectName: data.objectName,
      projects: projectsWithImages,
    });
  } catch (error: any) {
    console.error("API Error:", error?.message || error);
    return NextResponse.json({ error: "Failed to process image" }, { status: 500 });
  }
}
