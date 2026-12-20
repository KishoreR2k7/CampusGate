import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2, Users } from 'lucide-react';
import { http } from '../../api/http';
import { Button, Card, EmptyState, useToast } from '../../components/ui';

export function JoinSquadPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    let active = true;
    async function attemptJoin() {
      try {
        const res = await http.post(`/squads/${encodeURIComponent(code || '')}/join`);
        if (!active) return;
        showToast(`Joined ${res.data.squad.name}!`, 'success');
        navigate(`/app/squad/${res.data.squad.id}`, { replace: true });
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err?.response?.data?.error?.message || 'Unable to join this squad.'
        );
      }
    }
    if (code) attemptJoin();
    return () => {
      active = false;
    };
  }, [code, navigate, showToast]);

  return (
    <div className="min-h-screen bg-[#ECEEF2] flex justify-center">
      <div className="w-full max-w-[390px] min-h-screen bg-white border-x border-line p-4 flex items-center justify-center">
        {errorMsg ? (
          <EmptyState
            icon={Users}
            title="Could not join squad"
            hint={errorMsg}
            action={
              <Button onClick={() => navigate('/app/squad')}>Go to My Squads</Button>
            }
          />
        ) : (
          <Card className="w-full p-6 flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-8 h-8 text-accent animate-spin" aria-hidden="true" />
            <div className="text-[16px] font-bold text-ink">Joining Squad {code}...</div>
            <div className="text-[12px] text-muted">
              Verifying campus window and reserving your seat.
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
