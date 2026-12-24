/**
 * Clockie m2 — Popup 3-Month Calendar & Live Clock View Controller (UI Layer)
 *
 * Purpose:
 * - Renders the 3-month Monday-first calendar grid, Shift-click range selection with UTC day difference,
 *   and live seconds clock with automatic minute-digit and midnight-date rollover notifications.
 */

import { WEEKDAY_NAMES } from '../shared/constants.js';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONDAY_FIRST_HEADERS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function pad2(num) {
  return String(num).padStart(2, '0');
}

function toUtcDayMs(dateObj) {
  return Date.UTC(dateObj.year, dateObj.month, dateObj.day);
}

function isSameDay(a, b) {
  return Boolean(a && b && a.year === b.year && a.month === b.month && a.day === b.day);
}

function formatFullDate(dateObj) {
  const jsDate = new Date(dateObj.year, dateObj.month, dateObj.day);
  const weekday = WEEKDAY_NAMES[jsDate.getDay()];
  return `${weekday} ${pad2(dateObj.day)}/${pad2(dateObj.month + 1)}/${dateObj.year}`;
}

function offsetYearMonth(year, month, deltaMonths) {
  const shifted = new Date(year, month + deltaMonths, 1);
  return { year: shifted.getFullYear(), month: shifted.getMonth() };
}

export class CalendarViewController {
  constructor({ elements, onMinuteRollover }) {
    this._els = elements;
    this._onMinuteRollover = onMinuteRollover;

    const now = new Date();
    this._centerYear = now.getFullYear();
    this._centerMonth = now.getMonth();
    this._primaryDate = null;
    this._secondaryDate = null;
    this._lastDateKey = null;
    this._lastMinuteDigit = null;
    this._clockTimer = null;
  }

  start() {
    this._els.prevYearBtn.addEventListener('click', () => this._shiftCenterMonth(-12));
    this._els.prevMonthBtn.addEventListener('click', () => this._shiftCenterMonth(-1));
    this._els.nextMonthBtn.addEventListener('click', () => this._shiftCenterMonth(1));
    this._els.nextYearBtn.addEventListener('click', () => this._shiftCenterMonth(12));
    this._els.todayBtn.addEventListener('click', () => {
      const now = new Date();
      this._centerYear = now.getFullYear();
      this._centerMonth = now.getMonth();
      this.renderCalendar();
    });

    this.renderCalendar();
    this._renderSelectionSummary();
    this._updateLiveClock();
    this._clockTimer = setInterval(() => this._updateLiveClock(), 1000);
  }

  _getNormalizedRange() {
    if (!this._primaryDate || !this._secondaryDate) return null;
    return toUtcDayMs(this._primaryDate) <= toUtcDayMs(this._secondaryDate)
      ? { start: this._primaryDate, end: this._secondaryDate }
      : { start: this._secondaryDate, end: this._primaryDate };
  }

  _updateLiveClock() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const day = now.getDate();
    const dateText = formatFullDate({ year, month, day });
    const timeText = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
    this._els.liveClock.textContent = `Today: ${dateText} · ${timeText}`;

    const dateKey = `${year}-${month}-${day}`;
    if (this._lastDateKey !== null && this._lastDateKey !== dateKey) {
      this.renderCalendar();
    }
    this._lastDateKey = dateKey;

    const minuteDigit = now.getMinutes() % 10;
    if (this._lastMinuteDigit !== null && this._lastMinuteDigit !== minuteDigit) {
      if (typeof this._onMinuteRollover === 'function') {
        this._onMinuteRollover(minuteDigit);
      }
    }
    this._lastMinuteDigit = minuteDigit;
  }

  _renderSelectionSummary() {
    const container = this._els.selectionSummary;
    container.innerHTML = '';

    if (!this._primaryDate) {
      const hint = document.createElement('span');
      hint.className = 'selection-hint';
      hint.textContent = 'Click a date to select it, or hold Shift and click a second date for a range.';
      container.appendChild(hint);
      return;
    }

    const range = this._getNormalizedRange();
    if (!range) {
      const selectedSpan = document.createElement('span');
      selectedSpan.className = 'selection-primary';
      selectedSpan.textContent = `Selected date: ${formatFullDate(this._primaryDate)}`;

      const hintSpan = document.createElement('span');
      hintSpan.className = 'selection-hint';
      hintSpan.textContent = 'Hold Shift + click another date for difference';

      container.appendChild(selectedSpan);
      container.appendChild(hintSpan);
      return;
    }

    const diffDays = Math.round((toUtcDayMs(range.end) - toUtcDayMs(range.start)) / 86400000);
    const dayUnit = diffDays === 1 ? 'day' : 'days';

    const rangeSpan = document.createElement('span');
    rangeSpan.className = 'selection-primary';
    rangeSpan.textContent = `${formatFullDate(range.start)} – ${formatFullDate(range.end)}`;

    const diffSpan = document.createElement('span');
    diffSpan.className = 'selection-diff';
    diffSpan.textContent = `Difference between dates: ${diffDays} ${dayUnit}`;

    container.appendChild(rangeSpan);
    container.appendChild(diffSpan);
  }

  _buildMonthCard(year, month, isCenter, todayObj) {
    const card = document.createElement('div');
    card.className = `month-card${isCenter ? ' center-month' : ''}`;

    const heading = document.createElement('div');
    heading.className = 'month-heading';
    heading.textContent = `${MONTH_NAMES[month]} ${year}`;
    card.appendChild(heading);

    const weekdaysRow = document.createElement('div');
    weekdaysRow.className = 'weekdays-grid';
    for (const label of MONDAY_FIRST_HEADERS) {
      const cell = document.createElement('div');
      cell.className = 'weekday-cell';
      cell.textContent = label;
      weekdaysRow.appendChild(cell);
    }
    card.appendChild(weekdaysRow);

    const daysGrid = document.createElement('div');
    daysGrid.className = 'days-grid';

    const firstDayOfMonth = new Date(year, month, 1);
    const leadingEmptyCount = (firstDayOfMonth.getDay() + 6) % 7;

    const range = this._getNormalizedRange();
    const rangeStartMs = range ? toUtcDayMs(range.start) : null;
    const rangeEndMs = range ? toUtcDayMs(range.end) : null;

    for (let cellIndex = 0; cellIndex < 42; cellIndex++) {
      const dayOffset = cellIndex - leadingEmptyCount + 1;
      const cellDate = new Date(year, month, dayOffset);
      const cellObj = {
        year: cellDate.getFullYear(),
        month: cellDate.getMonth(),
        day: cellDate.getDate(),
      };
      const isOverflow = cellObj.month !== month || cellObj.year !== year;
      const cellMs = toUtcDayMs(cellObj);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-cell';
      btn.textContent = String(cellObj.day);
      btn.setAttribute('aria-label', formatFullDate(cellObj));

      if (isOverflow) {
        btn.classList.add('overflow-day');
      } else {
        if (isSameDay(cellObj, todayObj)) {
          btn.classList.add('is-today');
        }
        if (range) {
          if (cellMs === rangeStartMs || cellMs === rangeEndMs) {
            btn.classList.add('selected-edge');
          } else if (cellMs > rangeStartMs && cellMs < rangeEndMs) {
            btn.classList.add('in-range');
          }
        } else if (isSameDay(cellObj, this._primaryDate)) {
          btn.classList.add('selected-edge');
        }
      }

      btn.addEventListener('click', (event) => {
        if (event.shiftKey && this._primaryDate) {
          this._secondaryDate = cellObj;
        } else {
          this._primaryDate = cellObj;
          this._secondaryDate = null;
        }
        this.renderCalendar();
        this._renderSelectionSummary();
      });

      daysGrid.appendChild(btn);
    }

    card.appendChild(daysGrid);
    return card;
  }

  renderCalendar() {
    const prev = offsetYearMonth(this._centerYear, this._centerMonth, -1);
    const curr = { year: this._centerYear, month: this._centerMonth };
    const next = offsetYearMonth(this._centerYear, this._centerMonth, 1);

    this._els.rangeHeading.textContent = `${MONTH_NAMES[prev.month]} ${prev.year} – ${MONTH_NAMES[next.month]} ${next.year}`;

    const now = new Date();
    const todayObj = {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
    };

    this._els.monthsRow.innerHTML = '';
    this._els.monthsRow.appendChild(this._buildMonthCard(prev.year, prev.month, false, todayObj));
    this._els.monthsRow.appendChild(this._buildMonthCard(curr.year, curr.month, true, todayObj));
    this._els.monthsRow.appendChild(this._buildMonthCard(next.year, next.month, false, todayObj));
  }

  _shiftCenterMonth(deltaMonths) {
    const shifted = offsetYearMonth(this._centerYear, this._centerMonth, deltaMonths);
    this._centerYear = shifted.year;
    this._centerMonth = shifted.month;
    this.renderCalendar();
  }

  dispose() {
    if (this._clockTimer !== null) {
      clearInterval(this._clockTimer);
      this._clockTimer = null;
    }
  }
}
