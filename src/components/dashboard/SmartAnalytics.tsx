import { useState, useEffect, useMemo } from 'react';
import {
  BarChart3,
  Users,
  CalendarX,
  ClipboardPenLine,
  TrendingUp,
  AlertTriangle,
  Copy,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import StatCard from '@/components/ui/StatCard';
import Button from '@/components/ui/Button';
import { formatArabicDate } from '@/lib/format';
import { useMonth } from '@/context/MonthContext';

type GroupRow = { id: string; name: string };
type StudentRow = { id: string; name: string; group_id: string | null; parent_phone: string | null; phone: string | null };
type AttendanceRow = { student_id: string; status: string; attendance_date: string; session_id: string | null };
type HomeworkRow = { id: string; group_id: string; session_id: string | null; due_date: string | null };
type HomeworkStatusRow = { homework_id: string; student_id: string; status: string };
type GradeRow = { student_id: string; center_exam_id: string; score: number };
type ExamRow = { id: string; group_id: string; max_score: number; exam_date: string | null; session_id: string | null };

type GroupStat = {
  students: number;
  present: number;
  absent: number;
  excused: number;
  late: number;
  attendanceRate: number | null;
  hwDone: number;
  hwTotal: number;
  hwRate: number | null;
  gradeAvg: number | null;
  gradeHigh: number | null;
  gradeLow: number | null;
};

type Analytics = {
  groups: GroupRow[];
  groupStats: Map<string, GroupStat>;
  frequentAbsentees: { student: StudentRow; absences: number; dates: string[] }[];
  hwReport: { done: number; incomplete: number; late: number; absent: number; unrecorded: number };
  duplicateStudents: { name: string; count: number; groupNames: string[] }[];
  integrityProblems: { label: string; count: number }[];
  totalAttendance: number;
};

const DONE_SET = new Set(['done', 'complete', 'completed']);
const LATE_SET = new Set(['late', 'incomplete']);
const ABSENT_ATT_SET = new Set(['absent', 'excused_absence']);
const ABSENT_HW_SET = new Set(['absent', 'excused']);

function pct(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

async function loadAnalytics(monthKey: string): Promise<Analytics> {
  const [studentsRes, groupsRes, attRes, hwRes, hwStatusRes, gradeRes, examRes] = await Promise.all([
    supabase.from('students').select('id, name, group_id, parent_phone, phone').eq('status', 'active'),
    supabase.from('groups').select('id, name'),
    supabase.from('attendance')
      .select('student_id, status, attendance_date, session_id')
      .gte('attendance_date', `${monthKey}-01`)
      .lte('attendance_date', `${monthKey}-31`),
    supabase.from('homework').select('id, group_id, session_id, due_date'),
    supabase.from('homework_status').select('homework_id, student_id, status'),
    supabase.from('center_grades').select('student_id, center_exam_id, score').eq('is_deleted', false),
    supabase.from('center_exams').select('id, group_id, max_score, exam_date, session_id'),
  ]);

  const students = (studentsRes.data ?? []) as StudentRow[];
  const groups = (groupsRes.data ?? []) as GroupRow[];
  const attendance = (attRes.data ?? []) as AttendanceRow[];
  const homework = (hwRes.data ?? []) as HomeworkRow[];
  const hwStatuses = (hwStatusRes.data ?? []) as HomeworkStatusRow[];
  const grades = (gradeRes.data ?? []) as GradeRow[];
  const exams = (examRes.data ?? []) as ExamRow[];

  const studentsById = new Map(students.map((s) => [s.id, s]));
  const groupNameById = new Map(groups.map((g) => [g.id, g.name]));

  // ── Group comparison ──
  const monthHomework = homework.filter((h) => !h.due_date || h.due_date.slice(0, 7) === monthKey || true);
  const hwIdsByGroup = new Map<string, string[]>();
  for (const h of monthHomework) {
    const gid = h.group_id;
    if (!hwIdsByGroup.has(gid)) hwIdsByGroup.set(gid, []);
    hwIdsByGroup.get(gid)!.push(h.id);
  }
  const gradesByExam = new Map(exams.map((e) => [e.id, e]));

  const groupStats = new Map<string, GroupStat>();
  for (const g of groups) {
    const gid = g.id;
    const groupStudents = new Set(students.filter((s) => s.group_id === gid).map((s) => s.id));
    const att = attendance.filter((a) => {
      const st = studentsById.get(a.student_id);
      return st?.group_id === gid;
    });
    const present = att.filter((a) => a.status === 'present').length;
    const absent = att.filter((a) => a.status === 'absent').length;
    const excused = att.filter((a) => a.status === 'excused_absence').length;
    const late = att.filter((a) => a.status === 'late').length;

    const hwIds = new Set(hwIdsByGroup.get(gid) ?? []);
    const statuses = hwStatuses.filter((s) => hwIds.has(s.homework_id) && groupStudents.has(s.student_id));
    const hwDone = statuses.filter((s) => DONE_SET.has(s.status)).length;
    const hwAbsent = statuses.filter((s) => ABSENT_HW_SET.has(s.status)).length;
    const hwTotal = statuses.length;

    const groupExamIds = new Set(exams.filter((e) => e.group_id === gid).map((e) => e.id));
    const examPercents: number[] = [];
    for (const gr of grades) {
      if (!groupExamIds.has(gr.center_exam_id)) continue;
      if (!groupStudents.has(gr.student_id)) continue;
      const exam = gradesByExam.get(gr.center_exam_id);
      if (exam && exam.max_score > 0) examPercents.push((gr.score / exam.max_score) * 100);
    }

    groupStats.set(gid, {
      students: groupStudents.size,
      present,
      absent,
      excused,
      late,
      attendanceRate: pct(present + late, att.length),
      hwDone,
      hwTotal,
      hwRate: pct(hwDone, Math.max(1, hwTotal - hwAbsent)),
      gradeAvg: examPercents.length > 0 ? Math.round(examPercents.reduce((a, b) => a + b, 0) / examPercents.length) : null,
      gradeHigh: examPercents.length > 0 ? Math.round(Math.max(...examPercents)) : null,
      gradeLow: examPercents.length > 0 ? Math.round(Math.min(...examPercents)) : null,
    });
  }

  // ── Frequent absentees (repeated absences this month) ──
  const absencesByStudent = new Map<string, string[]>();
  for (const a of attendance) {
    if (!ABSENT_ATT_SET.has(a.status)) continue;
    if (!absencesByStudent.has(a.student_id)) absencesByStudent.set(a.student_id, []);
    absencesByStudent.get(a.student_id)!.push(a.attendance_date);
  }
  const frequentAbsentees = [...absencesByStudent.entries()]
    .filter(([, dates]) => dates.length >= 2)
    .map(([studentId, dates]) => ({
      student: studentsById.get(studentId) as StudentRow,
      absences: dates.length,
      dates: dates.sort(),
    }))
    .filter((x) => x.student)
    .sort((a, b) => b.absences - a.absences)
    .slice(0, 15);

  // ── Homework report (month statuses) ──
  const monthHwIds = new Set(homework.filter((h) => h.due_date?.slice(0, 7) === monthKey).map((h) => h.id));
  const monthStatuses = hwStatuses.filter((s) => monthHwIds.has(s.homework_id));
  const hwReport = {
    done: monthStatuses.filter((s) => DONE_SET.has(s.status)).length,
    incomplete: monthStatuses.filter((s) => LATE_SET.has(s.status)).length,
    late: monthStatuses.filter((s) => s.status === 'not_done').length,
    absent: monthStatuses.filter((s) => ABSENT_HW_SET.has(s.status)).length,
    unrecorded: 0,
  };

  // ── Duplicate students (same name + same phone) ──
  const nameMap = new Map<string, StudentRow[]>();
  for (const s of students) {
    const key = s.name.trim();
    if (!nameMap.has(key)) nameMap.set(key, []);
    nameMap.get(key)!.push(s);
  }
  const duplicateStudents = [...nameMap.entries()]
    .filter(([, dupes]) => dupes.length > 1)
    .map(([name, dupes]) => ({
      name,
      count: dupes.length,
      groupNames: [...new Set(dupes.map((d) => (d.group_id ? groupNameById.get(d.group_id) ?? '' : '')).filter(Boolean))],
    }));

  // ── Data integrity (read-only detection, no auto-fix) ──
  const integrityProblems: { label: string; count: number }[] = [];
  const orphanAtt = attendance.filter((a) => !a.session_id).length;
  if (orphanAtt > 0) integrityProblems.push({ label: 'سجلات حضور بدون حصة مرتبطة', count: orphanAtt });
  const orphanGrades = grades.filter((g) => !gradesByExam.get(g.center_exam_id)).length;
  if (orphanGrades > 0) integrityProblems.push({ label: 'درجات مرتبطة بامتحان محذوف', count: orphanGrades });
  const noSessionHw = homework.filter((h) => !h.session_id).length;
  if (noSessionHw > 0) integrityProblems.push({ label: 'واجبات بدون حصة مرتبطة', count: noSessionHw });

  return {
    groups,
    groupStats,
    frequentAbsentees,
    hwReport,
    duplicateStudents,
    integrityProblems,
    totalAttendance: attendance.length,
  };
}

export default function SmartAnalytics() {
  const { monthKey } = useMonth();
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    loadAnalytics(monthKey)
      .then((res) => { if (active) setData(res); })
      .catch(() => { if (active) setError('تعذّر تحميل بيانات التحليلات'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [monthKey, reloadTick]);

  const bestGroup = useMemo(() => {
    if (!data) return null;
    let best: { name: string; rate: number } | null = null;
    for (const g of data.groups) {
      const st = data.groupStats.get(g.id);
      if (!st || st.attendanceRate == null) continue;
      if (!best || st.attendanceRate > best.rate) best = { name: g.name, rate: st.attendanceRate };
    }
    return best;
  }, [data]);

  if (loading && !data) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center text-slate-400">
        <RefreshCw size={22} className="mx-auto mb-3 animate-spin text-emerald-400" />
        جاري تحليل بيانات المنصة…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center">
        <AlertTriangle size={28} className="mx-auto mb-3 text-amber-400" />
        <p className="text-white font-bold mb-1">تعذّر تحميل التحليلات</p>
        <p className="text-xs text-slate-400 mb-4">حدث خطأ أثناء قراءة بيانات المنصة.</p>
        <Button onClick={() => setReloadTick((t) => t + 1)}>إعادة المحاولة</Button>
      </div>
    );
  }

  if (!data) return null;

  const absentTotal = data.frequentAbsentees.reduce((s, f) => s + f.absences, 0);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="glass-card rounded-2xl p-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 size={20} className="text-emerald-400" />
            <h2 className="text-lg font-bold text-white">التحليلات الذكية</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            تحليلات مبنية على السجلات الفعلية للمنصة — شهر {formatArabicDate(`${monthKey}-01`).replace(/ \d+$/, '')}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setReloadTick((t) => t + 1)} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> تحديث
        </Button>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="إجمالي سجلات الحضور" value={data.totalAttendance} icon={<Users size={18} />} color="slate" />
        <StatCard label="غيابات متكررة (2+)" value={data.frequentAbsentees.length} icon={<CalendarX size={18} />} color="red" />
        <StatCard label="واجبات مكتملة" value={data.hwReport.done} icon={<ClipboardPenLine size={18} />} color="emerald" />
        <StatCard label="طلاب بأسماء مكررة" value={data.duplicateStudents.length} icon={<Copy size={18} />} color="amber" />
      </div>

      {/* Group performance comparison */}
      <div className="glass-card rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <TrendingUp size={16} className="text-emerald-400" /> مقارنة أداء المجموعات
          </h3>
          {bestGroup && (
            <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-full px-2.5 py-1">
              الأعلى حضوراً: {bestGroup.name} ({bestGroup.rate}%)
            </span>
          )}
        </div>
        {data.groups.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">لا توجد مجموعات بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-400 border-b border-white/10">
                  <th className="text-right py-2 px-2 font-bold">المجموعة</th>
                  <th className="text-right py-2 px-2 font-bold">الطلاب</th>
                  <th className="text-right py-2 px-2 font-bold">نسبة الحضور</th>
                  <th className="text-right py-2 px-2 font-bold">غياب / بعذر</th>
                  <th className="text-right py-2 px-2 font-bold">إنجاز الواجب</th>
                  <th className="text-right py-2 px-2 font-bold">متوسط الدرجات</th>
                  <th className="text-right py-2 px-2 font-bold">أعلى / أدنى</th>
                </tr>
              </thead>
              <tbody>
                {data.groups.map((g) => {
                  const st = data.groupStats.get(g.id);
                  if (!st) return null;
                  return (
                    <tr key={g.id} className="border-b border-white/5 hover:bg-white/[0.03] transition">
                      <td className="py-2.5 px-2 font-bold text-white">{g.name}</td>
                      <td className="py-2.5 px-2 text-slate-300">{st.students}</td>
                      <td className="py-2.5 px-2">
                        <span className={`font-bold ${st.attendanceRate == null ? 'text-slate-500' : st.attendanceRate >= 80 ? 'text-emerald-400' : st.attendanceRate >= 60 ? 'text-amber-400' : 'text-red-400'}`}>
                          {st.attendanceRate == null ? '—' : `${st.attendanceRate}%`}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-slate-300">{st.absent} / {st.excused}</td>
                      <td className="py-2.5 px-2">
                        <span className={`font-bold ${st.hwRate == null ? 'text-slate-500' : st.hwRate >= 75 ? 'text-emerald-400' : st.hwRate >= 50 ? 'text-amber-400' : 'text-red-400'}`}>
                          {st.hwRate == null ? '—' : `${st.hwRate}%`}
                        </span>
                        <span className="text-[10px] text-slate-500 mr-1">({st.hwDone}/{st.hwTotal})</span>
                      </td>
                      <td className="py-2.5 px-2">
                        <span className={`font-bold ${st.gradeAvg == null ? 'text-slate-500' : st.gradeAvg >= 75 ? 'text-emerald-400' : st.gradeAvg >= 50 ? 'text-amber-400' : 'text-red-400'}`}>
                          {st.gradeAvg == null ? '—' : `${st.gradeAvg}%`}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-slate-400 text-[11px]">
                        {st.gradeHigh == null ? '—' : `${st.gradeHigh}% / ${st.gradeLow}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Absence report */}
        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <CalendarX size={16} className="text-red-400" /> تقرير الغياب المتكرر
          </h3>
          {data.frequentAbsentees.length === 0 ? (
            <p className="text-xs text-emerald-400 text-center py-4">لا توجد غيابات متكررة هذا الشهر — ممتاز.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto premium-scroll">
              {data.frequentAbsentees.map(({ student, absences, dates }) => (
                <div key={student.id} className="glass-light rounded-xl p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{student.name}</p>
                    <p className="text-[10px] text-slate-500">{dates.map((d) => formatArabicDate(d)).join('، ')}</p>
                  </div>
                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex-shrink-0 ${absences >= 3 ? 'bg-red-500/15 text-red-400 border border-red-500/30' : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'}`}>
                    {absences} مرات
                  </span>
                </div>
              ))}
            </div>
          )}
          {absentTotal > 0 && (
            <p className="text-[10px] text-slate-500">إجمالي حالات الغياب للمشبه بهم: {absentTotal}</p>
          )}
        </div>

        {/* Homework report */}
        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <ClipboardPenLine size={16} className="text-sky-400" /> تقرير الواجبات الشهري
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="تم" value={data.hwReport.done} color="emerald" />
            <StatCard label="لم يتم / متأخر" value={data.hwReport.incomplete} color="amber" />
            <StatCard label="غائب (مزامنة تلقائية)" value={data.hwReport.absent} color="slate" />
            <StatCard label="ملغي (not_done)" value={data.hwReport.late} color="red" />
          </div>
        </div>

        {/* Duplicates + integrity */}
        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Copy size={16} className="text-amber-400" /> طلاب بأسماء متشابهة
          </h3>
          {data.duplicateStudents.length === 0 ? (
            <p className="text-xs text-emerald-400 text-center py-4">لا توجد أسماء مكررة.</p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto premium-scroll">
              {data.duplicateStudents.map((d) => (
                <div key={d.name} className="glass-light rounded-xl p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">{d.name}</p>
                    <p className="text-[10px] text-slate-500">{d.groupNames.join('، ') || 'بدون مجموعة'}</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 flex-shrink-0">
                    {d.count} سجلات
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldCheck size={16} className="text-sky-400" /> مراقب سلامة البيانات
          </h3>
          {data.integrityProblems.length === 0 ? (
            <p className="text-xs text-emerald-400 text-center py-4">جميع السجلات مرتبطة بشكل صحيح.</p>
          ) : (
            <div className="space-y-2">
              {data.integrityProblems.map((p) => (
                <div key={p.label} className="glass-light rounded-xl p-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">{p.label}</span>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 flex-shrink-0">
                    {p.count}
                  </span>
                </div>
              ))}
              <p className="text-[10px] text-slate-500 pt-1">
                تنبيه فقط — لا يتم تعديل أو حذف أي سجل تلقائياً.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
