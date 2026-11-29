import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  req: Request,
  { params }: { params: { id: string; passageId: string } }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sesi tidak valid." } },
        { status: 401 }
      );
    }

    const { id: examId, passageId } = params;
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

    const updateData: any = {};
    if (title !== undefined) updateData.title = title?.trim() || null;
    if (content !== undefined) updateData.content = String(content);
    if (image !== undefined) updateData.image = image || null;

    const updated = await prisma.questionPassage.update({
      where: { id: passageId },
      data: updateData,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error("Update passage error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal memperbarui teks bacaan." } },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { id: string; passageId: string } }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sesi tidak valid." } },
        { status: 401 }
      );
    }

    const { id: examId, passageId } = params;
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

    await prisma.questionPassage.delete({
      where: { id: passageId },
    });

    return NextResponse.json({ success: true, message: "Teks bacaan berhasil dihapus." });
  } catch (error) {
    console.error("Delete passage error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal menghapus teks bacaan." } },
      { status: 500 }
    );
  }
}
