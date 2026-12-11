export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { startAutoAnalysis } = await import('./lib/auto-analysis');
  startAutoAnalysis();
}
