"use client";

import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence, type Variants } from "framer-motion";
import { Star, ChevronLeft, ChevronRight, Quote } from "lucide-react";
import { PublicLandingTestimonial } from "../../lib/public-landing";

interface TestimonialsCarouselProps {
  testimonials: PublicLandingTestimonial[];
}

export function TestimonialsCarousel({ testimonials }: TestimonialsCarouselProps) {
  // Only reviews that came from the API; there is no way to add one from here.
  const items = testimonials;
  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState(0); // -1 for left, 1 for right
  const [isHovered, setIsHovered] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const slideNext = () => {
    if (items.length === 0) return;
    setDirection(1);
    setActiveIndex((prevIndex) => (prevIndex + 1) % items.length);
  };

  const slidePrev = () => {
    if (items.length === 0) return;
    setDirection(-1);
    setActiveIndex((prevIndex) => (prevIndex - 1 + items.length) % items.length);
  };

  const setIndex = (index: number) => {
    setDirection(index > activeIndex ? 1 : -1);
    setActiveIndex(index);
  };

  useEffect(() => {
    if (items.length === 0) return;
    if (!isHovered) {
      timerRef.current = setInterval(slideNext, 6000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [activeIndex, isHovered, items.length]);

  const variants: Variants = {
    enter: (dir: number) => ({
      x: dir > 0 ? 100 : -100,
      opacity: 0,
      scale: 0.95,
    }),
    center: {
      x: 0,
      opacity: 1,
      scale: 1,
      transition: {
        x: { type: "spring", stiffness: 300, damping: 30 },
        opacity: { duration: 0.25 },
        scale: { duration: 0.25 },
      },
    },
    exit: (dir: number) => ({
      x: dir < 0 ? 100 : -100,
      opacity: 0,
      scale: 0.95,
      transition: {
        x: { type: "spring", stiffness: 300, damping: 30 },
        opacity: { duration: 0.25 },
        scale: { duration: 0.25 },
      },
    }),
  };

  const currentItem = items[activeIndex];

  return (
    <div
      className="relative max-w-4xl mx-auto px-4 py-8 space-y-12"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Background Decorative Blob */}
      <div className="absolute inset-0 bg-gradient-to-tr from-blue-500/5 via-transparent to-purple-500/5 rounded-3xl -z-10 blur-xl pointer-events-none" />

      {/* Quote Icon Background */}
      <div className="absolute top-4 left-6 text-slate-150 dark:text-slate-900 pointer-events-none opacity-40 select-none">
        <Quote size={120} className="stroke-[1.5]" />
      </div>

      {/* Main Card Slot */}
      {currentItem && (
        <div className="relative min-h-[300px] sm:min-h-[260px] flex items-center justify-center overflow-hidden">
          <AnimatePresence initial={false} custom={direction} mode="wait">
            <motion.div
              key={currentItem.id}
              custom={direction}
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              className="w-full bg-white dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 backdrop-blur-sm rounded-3xl p-8 sm:p-10 shadow-xl flex flex-col justify-between"
            >
              <div>
                {/* Header with Title and Rating */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                  <div>
                    <h4 className="font-extrabold text-lg text-slate-900 dark:text-white leading-tight">
                      {currentItem.jobTitle}
                    </h4>
                    <div className="flex gap-0.5 mt-1">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          size={16}
                          className={`${
                            i < Math.floor(currentItem.score)
                              ? "text-amber-500 fill-amber-500"
                              : "text-slate-350 dark:text-slate-700"
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  
                  <span className="text-[11px] font-extrabold tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full uppercase">
                    Contrato Verificado
                  </span>
                </div>

                {/* Comment Body */}
                <p className="text-base sm:text-lg text-slate-655 dark:text-slate-300 leading-relaxed italic mb-8 relative z-10">
                  “{currentItem.comment}”
                </p>
              </div>

              {/* Footer with Author Details */}
              <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800/60 pt-6 mt-2">
                <div className="flex flex-col">
                  <span className="font-bold text-sm text-slate-900 dark:text-white">
                    {currentItem.authorName}
                  </span>
                  <span className="text-xs text-slate-400 dark:text-slate-500">
                    Evaluador
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
                  <span>Destinatario:</span>
                  <span className="bg-blue-500/10 px-2.5 py-1 rounded-lg">
                    {currentItem.targetName}
                  </span>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      )}

      {/* Control Buttons */}
      {items.length > 0 && (
        <div className="flex items-center justify-between mt-8">
          {/* Indicators */}
          <div className="flex gap-2.5">
            {items.map((_, index) => (
              <button
                key={index}
                onClick={() => setIndex(index)}
                className={`h-2.5 rounded-full transition-all duration-300 ${
                  index === activeIndex
                    ? "w-8 bg-blue-600 dark:bg-blue-400"
                    : "w-2.5 bg-slate-300 dark:bg-slate-700 hover:bg-slate-400 dark:hover:bg-slate-600"
                }`}
                aria-label={`Ir al testimonio ${index + 1}`}
              />
            ))}
          </div>

          {/* Arrow Controls */}
          <div className="flex gap-3">
            <button
              onClick={slidePrev}
              className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-650 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:bg-slate-700 flex items-center justify-center shadow-sm active:scale-95 transition-all duration-150 cursor-pointer"
              aria-label="Testimonio anterior"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              onClick={slideNext}
              className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-655 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:bg-slate-700 flex items-center justify-center shadow-sm active:scale-95 transition-all duration-150 cursor-pointer"
              aria-label="Siguiente testimonio"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
