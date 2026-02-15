
export type GamePhase = 'LOBBY' | 'PLAYING' | 'REVEALED' | 'WON';

export interface Bid {
  quantity: number;
  value: number;
  playerId: string;
}

export interface Player {
  id: string;
  dice: number[];
  diceCount: number;
  isReady: boolean;
  avatarId: number;
}

export interface GameState {
  roomId: string;
  phase: GamePhase;
  players: Record<string, Player>;
  playerSequence: string[];
  turnIndex: number;
  currentBid: Bid | null;
  lastAction?: {
    type: 'BID' | 'DUDO';
    playerId: string;
    targetPlayerId?: string;
    success?: boolean;
    diceSnapshot?: Record<string, number[]>;
  };
  winnerId?: string;
}
