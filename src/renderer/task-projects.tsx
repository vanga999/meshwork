import { useText } from './language.ts'
import { ChevronRight, Folder, FolderOpen, Pin, Plus } from 'lucide-react'
import { useState } from 'react'
import type { Project, Task } from '../shared/workflow.ts'
import { TaskRow } from './task.tsx'

const pinnedProjectsKey = 'meshwork.pinned-task-projects'

function loadPinnedProjects(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(pinnedProjectsKey) ?? '[]')
    return Array.isArray(saved) ? [...new Set(saved.filter((id): id is string => typeof id === 'string'))] : []
  } catch {
    return []
  }
}

type ProjectGroup = { id: string; name: string; configured: boolean; tasks: Task[] }
type TaskProjectsProps = {
  projects: Project[]
  tasks: Task[]
  visibleTasks: Task[]
  current?: Task
  expandedProjects: Record<string, boolean>
  setExpanded(projectId: string, expanded: boolean): void
  openTask(projectId: string): void
  selectTask(taskId: string): void
  showInfo(taskId: string): void
  removeTask(taskId: string): void
}

export function TaskProjects({ projects, tasks, visibleTasks, current, expandedProjects, setExpanded, openTask, selectTask, showInfo, removeTask }: TaskProjectsProps) {
  const tr=useText()
  const [pinned, setPinned] = useState(loadPinnedProjects)
  const pinnedIds = new Set(pinned)
  const visibleIds = new Set(visibleTasks.map(({ id }) => id))
  const groups = new Map<string, ProjectGroup>()
  for (const { id, name } of projects) groups.set(id, { id, name, configured: true, tasks: [] })
  for (const task of tasks) {
    const { id, name } = task.project
    let group = groups.get(id)
    if (!group) {
      group = { id, name, configured: false, tasks: [] }
      groups.set(id, group)
    }
    if (visibleIds.has(task.id)) group.tasks.push(task)
  }
  const orderedGroups = [
    ...pinned.map((id) => groups.get(id)).filter((group) => group !== undefined),
    ...[...groups.values()].filter(({ id }) => !pinnedIds.has(id)),
  ]

  function togglePin(id: string) {
    const next = pinnedIds.has(id) ? pinned.filter((projectId) => projectId !== id) : [id, ...pinned]
    localStorage.setItem(pinnedProjectsKey, JSON.stringify(next))
    setPinned(next)
  }

  return <ul className="task-projects" aria-label={tr("Projects")}>
    {orderedGroups.map(({ id, name, configured, tasks }) => {
      const containsCurrent = current?.project.id === id
      const expanded = expandedProjects[id] ?? containsCurrent
      const isPinned = pinnedIds.has(id)
      const contentId = `project-tasks-${id}`
      const ProjectIcon = expanded ? FolderOpen : Folder

      return <li key={id}>
        <div className={`task-project-header${containsCurrent ? ' current' : ''}`}>
          <button type="button" className="task-project-toggle" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(id, !expanded)}>
            <ChevronRight className="task-project-chevron" size={14} aria-hidden="true" />
            <ProjectIcon size={16} aria-hidden="true" />
            <span className="task-project-name" title={name}>{name}</span>
            <span className="task-project-count" aria-label={`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`}>{tasks.length}</span>
          </button>
          {configured && <button type="button" className="icon-button" aria-label={tr('New task in {}',name)} title={tr("New task")} onClick={() => openTask(id)}><Plus size={15} /></button>}
          <button type="button" className="icon-button task-project-pin" aria-label={tr('Pin {}',name)} aria-pressed={isPinned} title={isPinned ? tr("Unpin project") : tr("Pin project")} onClick={() => togglePin(id)}><Pin size={15} /></button>
        </div>
        <ul className="project-tasks" id={contentId} hidden={!expanded}>
          {expanded && (tasks.length ? tasks.map((task) => <li key={task.id}>
            <TaskRow task={task} selected={task.id === current?.id} select={() => selectTask(task.id)} showInfo={() => showInfo(task.id)} remove={() => removeTask(task.id)} />
          </li>) : <li className="empty-list">{tr("No tasks to show.")}</li>)}
        </ul>
      </li>
    })}
  </ul>
}
