import React from 'react';
import { eventsFile, googleLink, type CalendarEvent } from '../shared/calendar';

/** Two ways to save one event. `file` is its address on the server, which phones open best. Without one, the file is made here. */
const AddToCalendar: React.FC<{ event: CalendarEvent; file?: string }> = ({ event, file }) => (
  <div className="flex flex-col gap-3 sm:flex-row">
    <a href={googleLink(event)} target="_blank" rel="noopener noreferrer" className="btn btn-quiet flex-1">Google Calendar</a>
    {file
      ? <a href={file} className="btn btn-quiet flex-1">Apple or Outlook</a>
      : <a href={`data:text/calendar;charset=utf-8,${encodeURIComponent(eventsFile([event], new Date()))}`} download="halo.ics" className="btn btn-quiet flex-1">Apple or Outlook</a>}
  </div>
);

export default AddToCalendar;
