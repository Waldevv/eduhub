'use client';

import Image from 'next/image';
import { LogOut, Link2, Unlink } from 'lucide-react';
import { startDiscordLink, unlinkDiscord } from '@/lib/discord-link';
import { useAuth } from '@/contexts/AuthContext';
import { notify, errorMessage } from '@/lib/notify';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/**
 * Menu do usuário na barra roxa (avatar e nome): conectar/desconectar o Discord e sair.
 * É o mesmo para professor e estudante, para o acesso a essas opções ser igual nos dois lados.
 */
export function UserMenu() {
  const { user, logout, refresh } = useAuth();
  if (!user) return null;

  const handleDiscord = async () => {
    try {
      if (user.discord_id) {
        await unlinkDiscord();
        await refresh();
      } else {
        await startDiscordLink();
      }
    } catch (e) {
      notify.error(user.discord_id ? 'Não foi possível desconectar o Discord' : 'Não foi possível conectar o Discord', errorMessage(e, 'Tente novamente em instantes.'));
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-white/10 transition-colors">
          {user.avatar ? (
            <Image
              src={user.avatar}
              alt={user.name ?? ''}
              width={28}
              height={28}
              className="rounded-full"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-violet-400 flex items-center justify-center text-white text-xs font-medium">
              {user.name?.[0]?.toUpperCase() ?? 'U'}
            </div>
          )}
          <span className="text-sm font-medium text-white max-w-[120px] truncate hidden sm:block">
            {user.name}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={handleDiscord} className="cursor-pointer">
          {user.discord_id ? <Unlink className="w-4 h-4 mr-2" /> : <Link2 className="w-4 h-4 mr-2" />}
          {user.discord_id ? 'Desconectar Discord' : 'Conectar Discord'}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={logout}
          className="text-red-600 focus:text-red-600 cursor-pointer"
        >
          <LogOut className="w-4 h-4 mr-2" />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
