import { useEffect, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { rpc } from './api';

/** 사유로 만든 결재 문서 제목 {apply, report}. 치는 동안엔 0.25초 쉬었다 물음 */
export function useTitle(reason) {
  const [late, setLate] = useState(reason);
  useEffect(() => { const t = setTimeout(() => setLate(reason), 250); return () => clearTimeout(t); }, [reason]);
  const { data } = useQuery({ queryKey: ['title', late], queryFn: () => rpc('/api/title', { reason: late }), enabled: !!late?.trim(), placeholderData: keepPreviousData });
  return late?.trim() ? data : undefined;
}
