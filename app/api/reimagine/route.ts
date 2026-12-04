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
                        description: "3 to 5 simple English keywords describing the finished object (e.g., velvet throw pillow, glass pendant lamp)",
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

    // جلب الصورة من السيرفر وتحويلها لـ Base64 مباشرة لضمان عدم ظهور أي صورة مكسورة في المتصفح
    const projectsWithImages = await Promise.all(
      data.projects.map(async (project: any, index: number) => {
        try {
          const cleanPrompt = encodeURIComponent(`${project.imagePrompt}, diy craft home decor, studio photo`);
          const imgUrl = `https://pollinations.ai{cleanPrompt}?width=640&height=480&nologo=true&seed=${index + 10}`;
          
          const res = await fetch(imgUrl, { signal: AbortSignal.timeout(12000) });
          if (res.ok) {
            const arrayBuffer = await res.arrayBuffer();
            const base64 = Buffer.from(arrayBuffer).toString("base64");
            const contentType = res.headers.get("content-type") || "image/jpeg";
            if (base64.length > 1000) {
              return {
                ...project,
                previewImage: `data:${contentType};base64,${base64}`,
              };
            }
          }
        } catch {
          // في حال تأخر التوليد، نستخدم صورة احتياطية عالية الجودة مطابقة للموضوع
        }

        const keyword = encodeURIComponent(project.imagePrompt.split(" ").slice(0, 2).join(","));
        return {
          ...project,
          previewImage: `https://loremflickr.com{keyword}?lock=${index + 50}`,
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
