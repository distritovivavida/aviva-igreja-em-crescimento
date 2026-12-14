import { ActionStatus } from '@prisma/client';

export interface ConflictCheckEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string | null; // HH:mm
  responsibleKey: string | null;
  responsibleLabel: string | null;
  locationKey: string | null;
  locationLabel: string | null;
}

export interface CalendarConflict {
  type: 'PERSON' | 'LOCATION' | 'TIME';
  date: string;
  time: string | null;
  eventIds: [string, string];
  titles: [string, string];
  message: string;
}

function parseMinutes(hhmm: string | null): number | null {
  if (!hhmm) return null;
  const match = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function timesOverlap(t1: string | null, t2: string | null): boolean {
  const m1 = parseMinutes(t1);
  const m2 = parseMinutes(t2);
  if (m1 === null || m2 === null) return true; // all-day overlaps same-day event for person/location
  return Math.abs(m1 - m2) < 60;
}

export function detectCalendarConflicts(events: ReadonlyArray<ConflictCheckEvent>): CalendarConflict[] {
  const conflicts: CalendarConflict[] = [];
  const byDate = new Map<string, ConflictCheckEvent[]>();

  for (const ev of events) {
    if (!ev.date) continue;
    const list = byDate.get(ev.date) ?? [];
    list.push(ev);
    byDate.set(ev.date, list);
  }

  for (const [date, dayEvents] of byDate.entries()) {
    for (let i = 0; i < dayEvents.length; i++) {
      for (let j = i + 1; j < dayEvents.length; j++) {
        const a = dayEvents[i];
        const b = dayEvents[j];

        const samePerson =
          Boolean(a.responsibleKey) &&
          a.responsibleKey === b.responsibleKey &&
          timesOverlap(a.startTime, b.startTime);

        if (samePerson) {
          conflicts.push({
            type: 'PERSON',
            date,
            time: a.startTime || b.startTime,
            eventIds: [a.id, b.id],
            titles: [a.title, b.title],
            message: `Conflito de pessoa (${a.responsibleLabel || 'responsável'}): "${a.title}" e "${b.title}" na mesma data/horário.`,
          });
          continue;
        }

        const sameLocation =
          Boolean(a.locationKey) &&
          a.locationKey === b.locationKey &&
          timesOverlap(a.startTime, b.startTime);

        if (sameLocation) {
          conflicts.push({
            type: 'LOCATION',
            date,
            time: a.startTime || b.startTime,
            eventIds: [a.id, b.id],
            titles: [a.title, b.title],
            message: `Conflito de local (${a.locationLabel || 'mesmo local'}): "${a.title}" e "${b.title}" na mesma data/horário.`,
          });
          continue;
        }

        // Exact same timed slot in the district
        const m1 = parseMinutes(a.startTime);
        const m2 = parseMinutes(b.startTime);
        if (m1 !== null && m2 !== null && Math.abs(m1 - m2) < 60) {
          conflicts.push({
            type: 'TIME',
            date,
            time: a.startTime,
            eventIds: [a.id, b.id],
            titles: [a.title, b.title],
            message: `Conflito de horário (${a.startTime}): "${a.title}" e "${b.title}" coincidem no distrito.`,
          });
        }
      }
    }
  }

  return conflicts;
}

export function isActionOverdue(
  status: ActionStatus,
  startDate: Date | null,
  referenceDate: Date = new Date()
): boolean {
  if (!startDate) return false;
  if (
    status === ActionStatus.DONE ||
    status === ActionStatus.CANCELLED ||
    status === ActionStatus.IDEA
  ) {
    return false;
  }
  const todayUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  return startDate.getTime() < todayUtc;
}
