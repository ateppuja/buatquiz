import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sesi tidak valid." } },
        { status: 401 }
      );
    }

    const { id: examId } = params;
    const exam = await prisma.exam.findUnique({ where: { id: examId }, select: { schoolId: true } });
    if (!exam || exam.schoolId !== session.schoolId) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Ujian tidak ditemukan." } },
        { status: 404 }
      );
    }

    const passages = await prisma.questionPassage.findMany({
      where: { examId },
      orderBy: { orderIndex: "asc" },
    });

    return NextResponse.json({ success: true, data: passages });
  } catch (error) {
    console.error("Get passages error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal memuat daftar teks bacaan." } },
      { status: 500 }
    );
  }
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sesi tidak valid." } },
        { status: 401 }
      );
    }

    const { id: examId } = params;
    const exam = await prisma.exam.findUnique({ where: { id: examId }, select: { schoolId: true, teacherId: true } });
    if (!exam || exam.schoolId !== session.schoolId) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Ujian tidak ditemukan." } },
        { status: 404 }
      );
    }

    if (session.role === "TEACHER" && exam.teacherId !== session.userId) {
      return NextResponse.json(
        { success: false, error: { code: "FORBIDDEN", message: "Anda tidak memiliki akses ke ujian ini." } },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { title, content, image } = body;

    if (!content || !String(content).trim()) {
      return NextResponse.json(
        { success: false, error: { code: "INVALID_INPUT", message: "Isi teks bacaan / wacana wajib diisi." } },
        { status: 400 }
      );
    }

    const lastPassage = await prisma.questionPassage.findFirst({
      where: { examId },
      orderBy: { orderIndex: "desc" },
    });

    const passage = await prisma.questionPassage.create({
      data: {
        examId,
        title: title?.trim() || null,
        content: String(content),
        image: image || null,
        orderIndex: (lastPassage?.orderIndex ?? -1) + 1,
      },
    });

    return NextResponse.json({ success: true, data: passage });
  } catch (error) {
    console.error("Create passage error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal membuat teks bacaan." } },
      { status: 500 }
    );
  }
}
