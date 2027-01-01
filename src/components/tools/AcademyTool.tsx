import React, { useCallback, useEffect, useState } from 'react';
import { Award, Check, ChevronRight, PlayCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../../lib/api.ts';
import { exportCertificatePDF } from '../../lib/export.ts';
import { OFFLINE_ACADEMY_COURSES } from '../../data/offlineSeedData.ts';
import {
  awardLocalXp,
  enqueueSync,
  getLocalAcademyData,
  STORAGE_KEYS,
  writeJson,
} from '../../lib/offlineStore.ts';
import { recordLessonInMemory } from '../../lib/assistantMemory.ts';
import { touchStreak } from '../../lib/streaks.ts';
import { earnAiCredits } from '../../lib/aiCredits.ts';

interface Lesson {
  id: string;
  title: string;
  summary: string;
  keyTakeaways: string[];
  videoDuration: string;
}

interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
}

interface Course {
  id: number;
  title: string;
  category: string;
  instructor: string;
  durationMinutes: number;
  level: string;
  description: string;
  lessons: Lesson[];
  quiz: QuizQuestion[];
}

interface Enrollment {
  id: number;
  courseId: number;
  completedLessonIds: string[];
  quizScore: number | null;
  certificateCode: string | null;
  completedAt: string | null;
}

export const AcademyTool: React.FC = () => {
  const { profile, notify, refreshWorkspace } = useAuth();
  const { theme: c, isDark } = useTheme();
  const [courses, setCourses] = useState<Course[]>(() => OFFLINE_ACADEMY_COURSES);
  const [enrollments, setEnrollments] = useState<Enrollment[]>(() => getLocalAcademyData().enrollments);
  const [activeCourse, setActiveCourse] = useState<Course | null>(() => OFFLINE_ACADEMY_COURSES[0] || null);
  const [activeLessonIdx, setActiveLessonIdx] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  const loadAcademy = useCallback(async () => {
    const localData = getLocalAcademyData();
    setCourses(localData.courses);
    setEnrollments(localData.enrollments);
    try {
      const data = await apiFetch<{ courses: Course[]; enrollments: Enrollment[] }>('/api/academy');
      const safeCourses = Array.isArray(data?.courses) && data.courses.length > 0 ? data.courses : OFFLINE_ACADEMY_COURSES;
      const safeEnrollments = Array.isArray(data?.enrollments) ? data.enrollments : [];
      setCourses(safeCourses);
      setEnrollments(safeEnrollments);
      writeJson(STORAGE_KEYS.ACADEMY_ENROLLMENTS, safeEnrollments);
      if (safeCourses.length > 0 && !activeCourse) setActiveCourse(safeCourses[0]);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load courses.', 'error');
      }
    }
  }, [notify, activeCourse]);

  useEffect(() => {
    loadAcademy();
  }, [loadAcademy]);

  const safeEnrollments = Array.isArray(enrollments) ? enrollments : [];
  const safeCourses = Array.isArray(courses) ? courses : [];
  const activeEnrollment = safeEnrollments.find((e) => e.courseId === activeCourse?.id);
  const currentLesson = activeCourse?.lessons?.[activeLessonIdx];

  const markLessonComplete = async (lessonId: string) => {
    if (!activeCourse) return;
    try {
      await apiFetch('/api/academy/progress', {
        method: 'POST',
        body: JSON.stringify({ courseId: activeCourse.id, lessonId }),
      });
      recordLessonInMemory(`${activeCourse.title}: ${currentLesson?.title || lessonId}`, 'completed');
      touchStreak(true);
      earnAiCredits(50, `Completed lesson: ${currentLesson?.title || lessonId}`);
      await loadAcademy();
      await refreshWorkspace();
      notify('Lesson completed (+35 XP, +50 AI Credits).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const list = getLocalAcademyData().enrollments;
        const idx = list.findIndex((e) => e.courseId === activeCourse.id);
        let updated: Enrollment[];
        if (idx >= 0) {
          const prev = list[idx];
          const done = Array.isArray(prev.completedLessonIds) ? prev.completedLessonIds : [];
          const nextDone = done.includes(lessonId) ? done : [...done, lessonId];
          updated = list.map((e, i) => (i === idx ? { ...e, completedLessonIds: nextDone } : e));
        } else {
          updated = [
            ...list,
            {
              id: -Date.now(),
              courseId: activeCourse.id,
              completedLessonIds: [lessonId],
              quizScore: null,
              certificateCode: null,
              completedAt: null,
            },
          ];
        }
        writeJson(STORAGE_KEYS.ACADEMY_ENROLLMENTS, updated);
        setEnrollments(updated);
        awardLocalXp(35);
        recordLessonInMemory(`${activeCourse.title}: ${currentLesson?.title || lessonId}`, 'completed');
        touchStreak(true);
        earnAiCredits(50, `Completed lesson: ${currentLesson?.title || lessonId}`);
        enqueueSync('POST', '/api/academy/progress', { courseId: activeCourse.id, lessonId });
        await refreshWorkspace();
        notify('Lesson completed locally (+35 XP, +50 AI Credits).', 'success');
      } else {
        notify(err.message || 'Could not update progress.', 'error');
      }
    }
  };

  const submitQuiz = async () => {
    if (!activeCourse) return;
    const quizList = Array.isArray(activeCourse.quiz) ? activeCourse.quiz : [];
    const total = quizList.length;
    if (Object.keys(quizAnswers).length < total) {
      notify('Please answer all quiz questions before submitting.', 'info');
      return;
    }
    try {
      const result = await apiFetch<{ quizScore?: number | null; xpAwarded?: number }>('/api/academy/progress', {
        method: 'POST',
        body: JSON.stringify({ courseId: activeCourse.id, quizAnswers }),
      });
      const score = Number(result?.quizScore ?? 0);
      if (score >= 50) {
        recordLessonInMemory(`${activeCourse.title} Assessment`, 'completed');
        touchStreak(true);
        if ((result?.xpAwarded ?? 0) > 0) {
          earnAiCredits(50, `Passed ${activeCourse.title} quiz`);
        }
      }
      await loadAcademy();
      await refreshWorkspace();
      notify(`Quiz scored ${score}%.`, score >= 50 ? 'success' : 'info');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        enqueueSync('POST', '/api/academy/progress', { courseId: activeCourse.id, quizAnswers });
        notify('You are offline. Your answers are saved and will be graded when you reconnect.', 'info');
      } else {
        notify(err.message || 'Could not submit quiz.', 'error');
      }
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Course Catalog */}
      <div className="lg:col-span-4 space-y-3">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
          Courses
        </p>
        <div className="space-y-1">
          {safeCourses.map((course) => {
            const enr = safeEnrollments.find((e) => e.courseId === course.id);
            const doneCount = enr?.completedLessonIds?.length ?? 0;
            const totalLessons = course?.lessons?.length ?? 0;
            const selected = activeCourse?.id === course.id;
            return (
              <button
                key={course.id}
                type="button"
                onClick={() => {
                  setActiveCourse(course);
                  setActiveLessonIdx(0);
                  setQuizAnswers({});
                }}
                className="w-full text-left py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:opacity-80 transition-opacity"
              >
                <div className="min-w-0">
                  <h3
                    className="text-[17px] leading-[22px] truncate"
                    style={{ color: selected ? c.primary : c.text, fontWeight: selected ? 600 : 400 }}
                  >
                    {course.title}
                  </h3>
                  <p className="text-[15px] leading-[20px] mt-0.5 truncate" style={{ color: c.grey }}>
                    {course.category} · {doneCount}/{totalLessons} lessons
                    {enr?.certificateCode ? ' · Certified' : ''}
                  </p>
                </div>
                {selected ? (
                  <Check className="w-4 h-4 shrink-0" style={{ color: c.primary }} />
                ) : (
                  <ChevronRight className="w-4 h-4 shrink-0 opacity-45" style={{ color: c.grey }} />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Course Player & Quiz */}
      <div className="lg:col-span-8 space-y-6">
        {!activeCourse ? (
          <p className="text-[15px] px-1" style={{ color: c.grey }}>
            Select a course to start learning.
          </p>
        ) : (
          <>
            <div className="space-y-1.5 px-1">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                {activeCourse.instructor} · {activeCourse.level} · {activeCourse.durationMinutes} min
              </p>
              <h2 className="text-[28px] leading-[34px] font-bold tracking-[-0.03em]" style={{ color: c.text }}>
                {activeCourse.title}
              </h2>
              <p className="text-[15px] leading-[21px]" style={{ color: c.grey }}>
                {activeCourse.description}
              </p>
              {activeEnrollment?.certificateCode && (
                <button
                  type="button"
                  onClick={() =>
                    exportCertificatePDF({
                      studentName: profile?.displayName || profile?.email || 'Vusani Graduate',
                      courseTitle: activeCourse.title,
                      certificateCode: activeEnrollment.certificateCode!,
                      completedDate: new Date().toLocaleDateString(),
                    })
                  }
                  className="mt-2 inline-flex items-center gap-2 text-[15px] font-semibold cursor-pointer"
                  style={{ color: c.primary }}
                >
                  <Award className="w-4 h-4" />
                  Download Certificate
                </button>
              )}
            </div>

            {/* Lessons as Apple inset grouped list */}
            <div className="space-y-2">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                Lessons
              </p>
              <div className="space-y-1">
                {(activeCourse.lessons ?? []).map((l, idx) => {
                  const isDone = (activeEnrollment?.completedLessonIds ?? []).includes(l.id);
                  const selected = activeLessonIdx === idx;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setActiveLessonIdx(idx)}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-80"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {isDone ? (
                          <Check className="w-4 h-4 shrink-0" style={{ color: c.primary }} />
                        ) : (
                          <PlayCircle className="w-4 h-4 shrink-0" style={{ color: selected ? c.primary : c.grey }} />
                        )}
                        <span
                          className="text-[17px] leading-[22px] truncate"
                          style={{ color: selected ? c.primary : c.text, fontWeight: selected ? 600 : 400 }}
                        >
                          {l.title}
                        </span>
                      </div>
                      <span className="text-[15px] font-mono-num shrink-0" style={{ color: c.grey }}>
                        {l.videoDuration}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {currentLesson && (
              <div className="space-y-4 pt-2">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-[17px] leading-[22px] font-semibold" style={{ color: c.text }}>
                    {currentLesson.title}
                  </h3>
                  <span className="text-[13px] font-mono-num shrink-0" style={{ color: c.grey }}>
                    {currentLesson.videoDuration}
                  </span>
                </div>
                <p className="text-[15px] leading-[22px]" style={{ color: c.text }}>
                  {currentLesson.summary}
                </p>
                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                    Key Takeaways
                  </p>
                  <ul className="list-disc pl-5 text-[15px] space-y-1" style={{ color: c.text }}>
                    {(currentLesson.keyTakeaways ?? []).map((k) => (
                      <li key={k}>{k}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => markLessonComplete(currentLesson.id)}
                  className="px-5 h-[46px] rounded-[12px] text-[16px] font-semibold cursor-pointer"
                  style={{ backgroundColor: c.primary, color: c.onPrimary }}
                >
                  {(activeEnrollment?.completedLessonIds ?? []).includes(currentLesson.id)
                    ? 'Completed'
                    : 'Mark Lesson Complete'}
                </button>
              </div>
            )}

            {/* Assessment Quiz */}
            <div className="space-y-4">
              <div className="flex items-center justify-between px-1">
                <p className="text-[12px] font-semibold uppercase tracking-[0.06em]" style={{ color: c.grey }}>
                  Course Assessment
                </p>
                {activeEnrollment?.quizScore !== null && activeEnrollment?.quizScore !== undefined && (
                  <span className="font-mono-num text-[13px] font-semibold" style={{ color: c.primary }}>
                    Latest score: {activeEnrollment.quizScore}%
                  </span>
                )}
              </div>
              {(activeCourse.quiz ?? []).map((q, qIdx) => (
                <div key={qIdx} className="space-y-2">
                  <p className="text-[17px] leading-[22px] font-medium" style={{ color: c.text }}>
                    {q.question}
                  </p>
                  <div className="space-y-1">
                    {(q.options ?? []).map((opt, oIdx) => {
                      const picked = quizAnswers[qIdx] === oIdx;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() => setQuizAnswers({ ...quizAnswers, [qIdx]: oIdx })}
                          className="w-full py-2.5 flex items-center justify-between gap-3 text-left text-[15px] cursor-pointer hover:opacity-80"
                          style={{
                            color: picked ? c.primary : c.text,
                            fontWeight: picked ? 600 : 400,
                          }}
                        >
                          <span>{opt}</span>
                          {picked && <Check className="w-4 h-4 shrink-0" style={{ color: c.primary }} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={submitQuiz}
                className="px-5 h-[48px] rounded-[12px] text-[16px] font-semibold cursor-pointer"
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
              >
                Submit Assessment
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
