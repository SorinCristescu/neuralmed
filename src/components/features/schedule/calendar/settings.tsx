"use client";

import * as React from "react";
import { Info, Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useCalendar } from "./context";
import type { TBadgeVariant } from "./types";

// Calendar display preferences (ported from big-calendar's three settings
// inputs, gathered into one popover): badge variant, visible hours, working
// hours. Persisted per device via the provider's localStorage prefs.

const DAYS_RO = [
  { index: 1, name: "Luni" },
  { index: 2, name: "Marți" },
  { index: 3, name: "Miercuri" },
  { index: 4, name: "Joi" },
  { index: 5, name: "Vineri" },
  { index: 6, name: "Sâmbătă" },
  { index: 0, name: "Duminică" },
];

function HourSelect({
  value,
  onChange,
  idPrefix,
}: {
  value: number;
  onChange: (hour: number) => void;
  idPrefix: string;
}) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger id={idPrefix} size="sm" className="w-20 font-mono text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Array.from({ length: 25 }, (_, h) => (
          <SelectItem key={h} value={String(h)} className="font-mono text-xs">
            {String(h).padStart(2, "0")}:00
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function CalendarSettings() {
  const {
    badgeVariant,
    setBadgeVariant,
    visibleHours,
    setVisibleHours,
    workingHours,
    setWorkingHours,
  } = useCalendar();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Hint text="Preferințe calendar: stilul cardurilor, orele vizibile, programul de lucru" side="bottom">
          <Button
            variant="outline"
            size="icon"
            aria-label="Preferințe calendar"
            className="shrink-0"
          >
            <Settings2 className="size-4" />
          </Button>
        </Hint>
      </PopoverTrigger>

      {/* 22rem: a working-hours row (switch, day, two hour selects) needs ~306px. */}
      <PopoverContent align="end" className="max-h-[70vh] w-[22rem] max-w-[calc(100vw-1rem)] overflow-y-auto">
        <div className="grid gap-5">
          <div className="grid gap-2">
            <p className="text-sm font-semibold">Stil programări</p>
            <Select
              value={badgeVariant}
              onValueChange={(v) => setBadgeVariant(v as TBadgeVariant)}
            >
              <SelectTrigger size="sm" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dot">Punct</SelectItem>
                <SelectItem value="colored">Colorat</SelectItem>
                <SelectItem value="mixed">Mixt</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold">Ore vizibile</p>
              <Tooltip>
                <TooltipTrigger aria-label="Detalii ore vizibile">
                  <Info className="size-3 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent className="max-w-72 text-center">
                  Dacă o programare cade în afara orelor vizibile, intervalul
                  se lărgește automat ca să o cuprindă.
                </TooltipContent>
              </Tooltip>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <HourSelect
                idPrefix="visible-from"
                value={visibleHours.from}
                onChange={(from) => setVisibleHours((v) => ({ ...v, from }))}
              />
              <span className="text-muted-foreground">–</span>
              <HourSelect
                idPrefix="visible-to"
                value={visibleHours.to}
                onChange={(to) =>
                  setVisibleHours((v) => ({ ...v, to: to === 0 ? 24 : to }))
                }
              />
            </div>
          </div>

          <div className="grid gap-2">
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold">Program de lucru</p>
              <Tooltip>
                <TooltipTrigger aria-label="Detalii program de lucru">
                  <Info className="size-3 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent className="max-w-72 text-center">
                  Doar umbrire vizuală — orele rezervabile reale vin din
                  disponibilitatea fiecărui medic.
                </TooltipContent>
              </Tooltip>
            </div>
            <div className="grid gap-1.5">
              {DAYS_RO.map(({ index, name }) => {
                const day = workingHours[index] ?? { from: 0, to: 0 };
                const enabled = day.from !== day.to;
                return (
                  <div key={index} className="flex items-center gap-2">
                    <Switch
                      checked={enabled}
                      aria-label={`Activ ${name}`}
                      onCheckedChange={(on) =>
                        setWorkingHours((w) => ({
                          ...w,
                          [index]: on ? { from: 8, to: 18 } : { from: 0, to: 0 },
                        }))
                      }
                    />
                    <span className="w-20 text-xs">{name}</span>
                    {enabled && (
                      <div className="flex items-center gap-1">
                        <HourSelect
                          idPrefix={`wh-${index}-from`}
                          value={day.from}
                          onChange={(from) =>
                            setWorkingHours((w) => ({
                              ...w,
                              [index]: { ...w[index], from },
                            }))
                          }
                        />
                        <span className="text-muted-foreground">–</span>
                        <HourSelect
                          idPrefix={`wh-${index}-to`}
                          value={day.to}
                          onChange={(to) =>
                            setWorkingHours((w) => ({
                              ...w,
                              [index]: { ...w[index], to },
                            }))
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
