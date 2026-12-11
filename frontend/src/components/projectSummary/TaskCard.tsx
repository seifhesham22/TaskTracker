export interface TaskCardProps {
  task: {
    id: string;
    readableId: string;
    title: string;
  };
}

export function TaskCard({ task }: TaskCardProps) {
  return (
    <div className="task-card">
      <div className="task-card-header">
        <span className="task-number">{task.readableId}</span>
        <span className="task-title">{task.title}</span>
      </div>
      <button className="open-task-button" type="button">Open task</button>
    </div>
  );
}
