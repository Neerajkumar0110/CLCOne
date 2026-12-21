import React from 'react';
import { MyTasksBody, useMyTasks } from '@/components/TaskTargets';

// Learner › My tasks (2026-12-21, user ask): tasks a Teacher gave this candidate
// (one candidate, or the whole batch — one task each). Done in one click.
export default function LearnerMyTasks() {
  const my = useMyTasks(true);
  return (
    <div className="lmt-page" style={{ padding: 16, maxWidth: 1100, margin: '0 auto' }}>
      <MyTasksBody my={my} learner />
    </div>
  );
}
