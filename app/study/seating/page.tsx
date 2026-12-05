import { notFound } from 'next/navigation';
import { StudySeating } from '@/components/study/StudySeating';

/**
 * Study and marking page. Runs the baseline or the planner on in-memory mock
 * data, with no login and no Supabase keys. Only exists in mock mode:
 *
 *   NEXT_PUBLIC_DATA_MODE=mock npm run dev
 *   /study/seating?v=planner&task=task1
 *   /study/seating?v=baseline&task=task3
 *
 * Optional: script=2:fail,3:lost  latency=400  timeout=3000  p=P01  study=1 (shows the log export)
 */
export default async function StudySeatingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NEXT_PUBLIC_DATA_MODE !== 'mock') notFound();
  const params = await searchParams;
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '24px 16px' }}>
      <StudySeating
        variant={one('v') === 'baseline' ? 'baseline' : 'planner'}
        task={one('task') ?? 'task1'}
        script={one('script')}
        latencyMs={Number(one('latency') ?? 400)}
        timeoutMs={Number(one('timeout') ?? 3000)}
        participant={one('p') ?? ''}
        showLog={one('study') === '1'}
      />
    </main>
  );
}
