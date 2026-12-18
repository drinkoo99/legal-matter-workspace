"use client";

import { Eraser } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type PadValue = { method: "TYPED" | "DRAWN"; image: string | null };

const WIDTH = 600;
const HEIGHT = 200;
const INK = "#111c2d";

/** Renders a typed name as a signature image (PNG data URL) in the heading's serif italic. */
function typedImage(name: string): string | null {
  if (!name.trim()) return null;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const family =
    getComputedStyle(document.documentElement).getPropertyValue("--font-newsreader").trim() ||
    "Georgia";
  let size = 72;
  context.font = `italic ${size}px ${family}, Georgia, serif`;
  while (size > 24 && context.measureText(name).width > WIDTH - 40) {
    size -= 4;
    context.font = `italic ${size}px ${family}, Georgia, serif`;
  }
  context.fillStyle = INK;
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.fillText(name, WIDTH / 2, HEIGHT / 2);
  return canvas.toDataURL("image/png");
}

/**
 * Signature input with two modes: Type (the name drawn in a signature style) and Draw (pointer,
 * touch or pen). Either way the result is a PNG, which the server validates and stamps.
 */
export function SignaturePad({
  name,
  onChange,
  disabled,
}: {
  name: string;
  onChange: (value: PadValue) => void;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<"TYPED" | "DRAWN">("TYPED");
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);
  const typedId = useId();

  // Typed mode follows the full name field.
  useEffect(() => {
    if (mode !== "TYPED") return;
    const handle = window.setTimeout(() => {
      void document.fonts.ready.then(() => onChange({ method: "TYPED", image: typedImage(name) }));
    }, 150);
    return () => window.clearTimeout(handle);
  }, [mode, name, onChange]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * WIDTH,
      y: ((event.clientY - box.top) / box.height) * HEIGHT,
    };
  };

  const clear = () => {
    canvas.current?.getContext("2d")?.clearRect(0, 0, WIDTH, HEIGHT);
    setHasInk(false);
    onChange({ method: "DRAWN", image: null });
  };

  const switchTo = (next: "TYPED" | "DRAWN") => {
    setMode(next);
    if (next === "DRAWN") {
      setHasInk(false);
      onChange({ method: "DRAWN", image: null });
    }
  };

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label="Signature style"
        className="flex gap-1 rounded-md bg-muted p-0.5"
      >
        {(["TYPED", "DRAWN"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            disabled={disabled}
            onClick={() => switchTo(m)}
            className={cn(
              "flex-1 rounded-sm px-3 py-1.5 text-body-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              mode === m
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m === "TYPED" ? "Type" : "Draw"}
          </button>
        ))}
      </div>

      {mode === "TYPED" ? (
        <div
          id={typedId}
          aria-label="Signature preview"
          className="flex h-24 items-center justify-center overflow-hidden rounded-md border border-border bg-card px-4 font-heading text-[2.25rem] text-foreground italic"
        >
          {name.trim() || (
            <span className="font-sans text-body-sm not-italic text-muted-foreground">
              Your name appears here
            </span>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label className="text-body-sm font-medium">Draw your signature</Label>
          <div className="relative rounded-md border border-border bg-card">
            <canvas
              ref={canvas}
              width={WIDTH}
              height={HEIGHT}
              aria-label="Signature drawing area. Draw with a mouse, finger or pen."
              role="img"
              className="block h-36 w-full touch-none"
              onPointerDown={(event) => {
                if (disabled) return;
                const context = event.currentTarget.getContext("2d");
                if (!context) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                drawing.current = true;
                const { x, y } = point(event);
                context.strokeStyle = INK;
                context.lineWidth = 3.2;
                context.lineCap = "round";
                context.lineJoin = "round";
                context.beginPath();
                context.moveTo(x, y);
              }}
              onPointerMove={(event) => {
                if (!drawing.current) return;
                const context = event.currentTarget.getContext("2d");
                const { x, y } = point(event);
                context?.lineTo(x, y);
                context?.stroke();
              }}
              onPointerUp={() => {
                if (!drawing.current) return;
                drawing.current = false;
                setHasInk(true);
                onChange({
                  method: "DRAWN",
                  image: canvas.current?.toDataURL("image/png") ?? null,
                });
              }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-6 bottom-6 border-b border-dashed border-border-strong/40"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-label text-muted-foreground">
              {hasInk ? "Signature captured" : "Sign above the line"}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || !hasInk}
              onClick={clear}
            >
              <Eraser /> Clear
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Full name + pad, with a label, as used by both signing screens. */
export function NameField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-body-sm font-medium">
        Full name
      </Label>
      <Input
        id={id}
        value={value}
        maxLength={120}
        disabled={disabled}
        autoComplete="name"
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
