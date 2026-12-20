import React, { ReactNode } from 'react';
import { GridLayout } from './GraphicsLayout.tsx';

export interface HomeLayoutProps {
  headerLeft?: ReactNode;
  headerCenter?: ReactNode;
  headerRight?: ReactNode;
  title?: ReactNode;
  titleRight?: ReactNode;
  chips?: ReactNode;
  banner?: ReactNode;
  children?: ReactNode; // Card3DLayout grid items go here
  bottomNav?: ReactNode;
}

export default function HomeLayout({
  headerLeft,
  headerCenter,
  headerRight,
  title,
  titleRight,
  chips,
  banner,
  children,
  bottomNav,
}: HomeLayoutProps) {
  return (
    <div className="space-y-4">
      {(headerLeft || headerCenter || headerRight) && (
        <div className="flex items-center gap-3">
          <div className="shrink-0">{headerLeft}</div>
          <div className="flex-1 min-w-0 text-center">{headerCenter}</div>
          <div className="shrink-0 flex items-center justify-end gap-2">{headerRight}</div>
        </div>
      )}

      {(title || titleRight) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0 flex-1">{title}</div>
          {titleRight && <div className="shrink-0">{titleRight}</div>}
        </div>
      )}

      {chips && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar max-w-full">
          {chips}
        </div>
      )}

      {banner}

      <GridLayout>{children}</GridLayout>

      {bottomNav && (
        <div className="pt-2 flex justify-center">{bottomNav}</div>
      )}
    </div>
  );
}
