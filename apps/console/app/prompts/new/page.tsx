import type { Metadata } from 'next';
import { PageHeader } from '@/components/ui';
import { activeVersion, getPrompt } from '@/lib/prompts';
import { NewVersionForm } from './form';

export const metadata: Metadata = { title: 'New prompt version' };
export const dynamic = 'force-dynamic';

export default function NewVersion() {
  const live = activeVersion(getPrompt('support-agent').id);
  return (
    <>
      <PageHeader title="Write a version" description={`Starts from live v${live.version}. Saving creates a candidate; nothing changes for customers until you test or publish it.`} />
      <NewVersionForm initial={live.content} />
    </>
  );
}
