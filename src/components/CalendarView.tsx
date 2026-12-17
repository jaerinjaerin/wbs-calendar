'use client';

import { useRef, useEffect, forwardRef, useImperativeHandle, useState } from 'react';
import type { ComponentType } from 'react';
import '@toast-ui/calendar/dist/toastui-calendar.min.css';
import type { Task, WbsNode, User } from '@/types';
import { getHolidays } from '@/lib/holidays';
import { lighter80 } from '@/lib/color';
import { isoWeek, maxStackDepth, monthWeeks } from '@/lib/monthStack';
import { addDays } from '@/lib/mobileDrag';
import type { DayRange } from '@/lib/monthStack';
import { useIsMobile } from '@/lib/useIsMobile';
import { useHasTouch } from '@/lib/useHasTouch';
import { useLongPressDrag, NEW_CALENDAR_ID } from '@/components/useLongPressDrag';

function pad(n: number) { return n.toString().padStart(2, '0'); }

// Default date span, plus the ISO week of the row's Monday on Sundays
const template = {
  monthGridHeader: (m: any) => {
    const cls = `toastui-calendar-weekday-grid-date${m.isToday ? ' toastui-calendar-weekday-grid-date-decorator' : ''}`;
    const date = `<span class="${cls}">${Number(m.date.slice(8))}</span>`;
    // weekends are hidden, so the week number sits on Monday, the first column
    if (m.day !== 1) return date;
    return `${date}<span class="week-number">W${isoWeek(m.date)}</span>`;
  },
};

interface CalendarViewProps {
  tasks: Task[];
  wbsNodes: WbsNode[];
  users: User[];
  onClickEvent: (taskId: string, rect: DOMRect) => void;
  onUpdateTask: (taskId: string, changes: Partial<Task>) => void;
  onSelectDateRange: (start: string, end: string) => void;
  onAddTask: () => void;
  onMoveTask: (taskId: string, next: DayRange, prev: DayRange) => void;
  onPickDate: (date: string) => void;
}

export interface CalendarViewHandle {
  getContainerEl: () => HTMLElement | null;
  getInstance: () => any;
}

// ponytail: calendars prop lets the library own color mapping per calendarId
function toCalendarInfos(wbsNodes: WbsNode[]) {
  return wbsNodes.map((n) => {
    const c = n.color ?? '#4472C4';
    return {
      id: n.id,
      name: n.name,
      backgroundColor: lighter80(c),
      borderColor: c,
      color: '#333',
    };
  });
}

function toCalendarEvents(tasks: Task[], users: User[]) {
  const userMap = new Map(users.map((u) => [u.id, u]));

  return tasks.map((task) => {
    const assignee = task.assignee_id ? userMap.get(task.assignee_id) : null;
    return {
      id: task.id,
      calendarId: task.wbs_node_id,
      title: task.name,
      start: task.start_date,
      end: task.end_date,
      category: 'allday' as const,
      body: assignee?.name ?? '',
    };
  });
}

const CalendarView = forwardRef<CalendarViewHandle, CalendarViewProps>(
  function CalendarView({ tasks, wbsNodes, users, onClickEvent, onUpdateTask, onSelectDateRange, onAddTask, onMoveTask, onPickDate }, ref) {
    const calRef = useRef<any>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const mouseDownPos = useRef<{ x: number; y: number } | null>(null);
    const [dateLabel, setDateLabel] = useState('');
    const [viewMonth, setViewMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
    // ponytail: @toast-ui/calendar reads `window` at module-eval time, which
    // crashes Next's SSR/prerender pass. Loading it lazily in an effect keeps
    // it out of the server bundle's eval path without routing it through
    // next/dynamic, whose LoadableComponent swallows the ref (see CalendarView
    // usage in page.tsx — calendarRef must reach the real instance).
    const [CalendarComp, setCalendarComp] = useState<ComponentType<any> | null>(null);

    useEffect(() => {
      import('@toast-ui/react-calendar').then((mod) => setCalendarComp(() => mod.default));
    }, []);

    // Toast UI only re-measures on window resize. Anything else that changes this area's width
    // (collapsing the sidebar) gets a synthetic resize, once per frame.
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      let width = el.clientWidth;
      let frame = 0;
      const ro = new ResizeObserver(() => {
        if (el.clientWidth === width) return;
        width = el.clientWidth;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
      });
      ro.observe(el);
      return () => { ro.disconnect(); cancelAnimationFrame(frame); };
    }, []);

    useImperativeHandle(ref, () => ({
      getContainerEl: () => containerRef.current,
      getInstance: () => calRef.current?.getInstance?.(),
    }));

    function updateDateLabel() {
      const inst = calRef.current?.getInstance?.();
      if (!inst) return;
      const date = inst.getDate();
      const d = date.toDate ? date.toDate() : new Date(date);
      setDateLabel(`${d.getFullYear()}년 ${d.getMonth() + 1}월`);
      setViewMonth({ y: d.getFullYear(), m: d.getMonth() });
    }

    useEffect(() => {
      updateDateLabel();
    }, [CalendarComp]);

    function navigate(direction: 'prev' | 'next' | 'today') {
      const inst = calRef.current?.getInstance?.();
      if (!inst) return;
      if (direction === 'today') inst.today();
      else if (direction === 'prev') inst.prev();
      else inst.next();
      updateDateLabel();
    }

    // layout and Toast UI's mouse drag follow screen width; touch gestures follow the device, so an iPad gets both
    const mobile = useIsMobile();
    const touch = useHasTouch();

    // Horizontal swipe on the grid changes month. A lifted long-press drag calls preventDefault
    // on its touchend before it bubbles here, so dragging a task never flips the month.
    useEffect(() => {
      const el = containerRef.current;
      if (!touch || !el) return;
      let start: { x: number; y: number } | null = null;
      const onStart = (e: TouchEvent) => {
        start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      };
      const onEnd = (e: TouchEvent) => {
        const s = start;
        start = null;
        if (!s || e.defaultPrevented || e.touches.length) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x;
        const dy = t.clientY - s.y;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        navigate(dx < 0 ? 'next' : 'prev');
      };
      el.addEventListener('touchstart', onStart, { passive: true });
      el.addEventListener('touchend', onEnd);
      return () => {
        el.removeEventListener('touchstart', onStart);
        el.removeEventListener('touchend', onEnd);
      };
    }, [touch]);

    const calendars = [
      ...toCalendarInfos(wbsNodes),
      { id: '_holiday', name: '공휴일', backgroundColor: '#fef2f2', borderColor: '#ef4444' },
      { id: NEW_CALENDAR_ID, name: '새 작업', backgroundColor: '#ffffff', borderColor: '#111111' },
    ];

    const currentYear = new Date().getFullYear();
    const holidayEvents = [currentYear - 1, currentYear, currentYear + 1].flatMap((y) =>
      getHolidays(y).map((h) => ({
        id: `hol_${h.date}`,
        calendarId: '_holiday',
        title: h.name,
        start: h.date,
        end: h.date,
        category: 'allday' as const,
        isReadOnly: true,
      }))
    );

    const events = [...toCalendarEvents(tasks, users), ...holidayEvents];

    // Show every stacked event instead of "+N": cap = deepest stack this month, and
    // rows grow tall enough to hold it (wrapper scrolls). Toast UI rows share one height.
    const weeks = monthWeeks(viewMonth.y, viewMonth.m);
    // only Mon–Fri is shown, so weekend-only events don't make rows taller
    const depth = maxStackDepth(events, weeks.map((w) => ({ start: addDays(w.start, 1), end: addDays(w.end, -1) })));
    // 31 day-name header; per row: 3 padding + 27 date bar + 26 per event + 4 slack
    const neededHeight = 31 + weeks.length * (34 + depth * 26);

    const overlay = useLongPressDrag({
      enabled: touch,
      containerRef,
      getInstance: () => calRef.current?.getInstance?.(),
      weeks,
      getRange: (id) => {
        const t = tasks.find((x) => x.id === id);
        return t ? { start: t.start_date, end: t.end_date } : null;
      },
      onTapTask: onClickEvent,
      onTapDate: onPickDate,
      onMoveTask,
      onDropNew: onPickDate,
    });

    return (
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="bg-canvas border-b border-hairline px-3 md:px-5">
          <div className="flex items-center justify-end py-1.5 gap-1">
            <button className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer border-none bg-transparent hover:bg-surface-card" aria-label="검색">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>
            </button>
            <button className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer border-none bg-transparent hover:bg-surface-card" aria-label="작업 추가" onClick={onAddTask}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
          </div>
          <div className="flex items-center justify-between pb-2.5">
            <span className={`text-title-md md:text-title-lg ${overlay ? 'text-accent' : ''}`}>{overlay ? overlay.hint : dateLabel}</span>
            <div className="flex items-center gap-1">
              <button className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer border-none bg-transparent text-muted hover:bg-surface-card" aria-label="이전 달" onClick={() => navigate('prev')}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
              </button>
              <button className="text-body-sm px-4 py-1.5 rounded-pill border border-hairline bg-canvas cursor-pointer font-medium hover:bg-surface-card" onClick={() => navigate('today')}>오늘</button>
              <button className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer border-none bg-transparent text-muted hover:bg-surface-card" aria-label="다음 달" onClick={() => navigate('next')}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
            </div>
          </div>
        </div>
        <div ref={containerRef} className={`relative flex-1 overflow-auto p-2 md:p-4 md:px-5 ${touch ? 'select-none [-webkit-touch-callout:none]' : ''}`} onMouseDown={(e) => { mouseDownPos.current = { x: e.clientX, y: e.clientY }; }}>
          {overlay?.box && <div className="absolute z-[1] pointer-events-none rounded-sm bg-accent/15 ring-2 ring-accent" style={overlay.box} />}
          {touch && (
            // iOS 18+ plays a haptic when a switch toggles; clicked from touchend only
            <label id="haptic-switch" aria-hidden="true" className="fixed -left-[9999px] opacity-0">
              <input type="checkbox" tabIndex={-1} {...{ switch: '' }} />
            </label>
          )}
          {CalendarComp && (
            <CalendarComp
              ref={calRef}
              height={`max(100%, ${neededHeight}px)`}
              view="month"
              calendars={calendars}
              events={events}
              month={{ startDayOfWeek: 0, isAlways6Weeks: false, visibleEventCount: depth, workweek: true }}
              week={{ startDayOfWeek: 0 }}
              template={template}
              usageStatistics={false}
              useDetailPopup={false}
              useFormPopup={false}
              isReadOnly={mobile}
              gridSelection={!mobile}
              onClickEvent={(e: any) => {
                const block = containerRef.current?.querySelector(`[data-event-id="${e.event.id}"]`);
                const bar = block?.querySelector('.toastui-calendar-weekday-event') ?? block;
                const rect = bar?.getBoundingClientRect() ?? new DOMRect(0, 0, 0, 0);
                onClickEvent(e.event.id, rect);
              }}
              onSelectDateTime={(e: any) => {
                const toLocal = (v: any) => {
                  const d = v.toDate ? v.toDate() : new Date(v);
                  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                };
                const start = toLocal(e.start);
                const end = toLocal(e.end);
                // ponytail: distinguish click from drag via mouse travel distance
                const down = mouseDownPos.current;
                const up = e.nativeEvent;
                const moved = down && up ? Math.hypot(up.clientX - down.x, up.clientY - down.y) > 5 : false;
                if (start !== end || moved) onSelectDateRange(start, end);
                calRef.current?.getInstance?.().clearGridSelections();
              }}
              onBeforeUpdateEvent={(e: any) => {
                const { event, changes } = e;
                // ponytail: updateEvent() gives instant visual feedback; Supabase sync is async
                const inst = calRef.current?.getInstance?.();
                if (inst) {
                  inst.updateEvent(event.id, event.calendarId, changes);
                }
                const toLocal = (v: any) => {
                  const d = v.toDate ? v.toDate() : new Date(v);
                  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                };
                const updates: Partial<Task> = {};
                if (changes.start) {
                  updates.start_date = toLocal(changes.start);
                }
                if (changes.end) {
                  updates.end_date = toLocal(changes.end);
                }
                if (Object.keys(updates).length > 0) {
                  onUpdateTask(event.id, updates);
                }
              }}
            />
          )}
        </div>
      </div>
    );
  }
);

export default CalendarView;
