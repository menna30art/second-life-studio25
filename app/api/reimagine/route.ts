import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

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
                        description: "Short English prompt (max 12 words) of the finished upcycled product on a clean studio background",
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
      data.projects.map(async (project: any, index: number) => {
        try {
          const imgRes = await ai.models.generateContent({
            model: "gemini-3.1-flash-lite-image",
            contents: `Product photo of ${project.imagePrompt}, bright modern home, photorealistic`,
            config: {
              responseModalities: ["IMAGE"],
            },
          });

          const parts = imgRes.candidates?.at(0)?.content?.parts || [];
          const imagePart = parts.find((p: any) => p.inlineData);
          const base64Data = imagePart?.inlineData?.data;
          const mimeType = imagePart?.inlineData?.mimeType || "image/png";

          if (base64Data) {
            return {
              ...project,
              previewImage: `data:${mimeType};base64,${base64Data}`,
            };
          }
        } catch {
          // Fallback to Pollinations
        }

        const cleanPrompt = encodeURIComponent(`${project.imagePrompt}, studio product photography, photorealistic`);
        return {
          ...project,
          previewImage: `https://pollinations.ai{cleanPrompt}?width=800&height=600&model=flux&nologo=true&seed=${100 + index}`,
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
