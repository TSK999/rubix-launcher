import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ subscribe:vi.fn(), profile:vi.fn(), off:vi.fn() }));
const user={id:'11111111-1111-4111-8111-111111111111'};
vi.mock('@/integrations/supabase/client',()=>({supabase:{auth:{onAuthStateChange:h.subscribe,getSession:()=>Promise.resolve({data:{session:{user}}})},from:()=>({select:()=>({eq:()=>({maybeSingle:h.profile})})})}}));
import { useRubixAuth } from '@/hooks/useRubixAuth';
it('uses one subscription and profile request for simultaneous account consumers',async()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
  h.subscribe.mockReturnValue({data:{subscription:{unsubscribe:h.off}}});h.profile.mockResolvedValue({data:{user_id:user.id,username:'Fixture'},error:null});
  const el=document.createElement('div');document.body.append(el);const root=createRoot(el);
  const Consumer=()=>{const auth=useRubixAuth();return createElement('span',null,auth.loading?'loading':auth.user?.id);};
  await act(async()=>root.render(createElement('div',null,createElement(Consumer),createElement(Consumer),createElement(Consumer))));
  expect(h.subscribe).toHaveBeenCalledTimes(1);expect(h.profile).toHaveBeenCalledTimes(1);expect(el.textContent).toContain(user.id);
  act(()=>root.unmount());expect(h.off).toHaveBeenCalledTimes(1);el.remove();
});
