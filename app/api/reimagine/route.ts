import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function getPixabayPhoto(query: string): Promise<string | null> {
  try {
    const apiKey = process.env.PIXABAY_API_KEY;
    if (!apiKey) return null;

    const res = await fetch(
      `https://pixabay.com{apiKey}&q=${encodeURIComponent(query)}&image_type=photo&orientation=horizontal&per_page=3&safesearch=true`,
      { signal: AbortSignal.timeout(5000) }
    );

    if (!res.ok) return null;
    const data = await res.json();
    return data?.hits?.[0]?.webformatURL || null;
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
                        description: "2 simple English words for searching a real stock photo of the finished product (e.g., pendant lamp, throw pillow, tote bag, plant pot, wall shelf)",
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
        const photoUrl =
          (await getPixabayPhoto(project.imagePrompt)) ||
          (await getPixabayPhoto(project.title.split(" ").slice(-2).join(" ")));

        return {
          ...project,
          previewImage: photoUrl,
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
