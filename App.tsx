import React, { useState, useEffect, useCallback } from 'react';
import { getDatabase, ref, set, onValue, update, remove, get } from 'firebase/database';
import { db, createLocalPlayer, getRoomRef } from './firebase';
import { GameState, Player, Bid, GamePhase } from './types';
import { IconPlus, IconMinus, IconCheck, IconEye, IconCup, IconTrophy, IconUser, IconPlay, IconExit } from './components/Icons';
import { DiceIcon } from './components/DiceIcon';
import { GoogleGenAI } from "@google/genai";

const INITIAL_DICE_COUNT = 5;

const App: React.FC = () => {
  const [pid] = useState(createLocalPlayer());
  const [roomId, setRoomId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [inputRoomId, setInputRoomId] = useState('');
  const [cupOpen, setCupOpen] = useState(false);
  
  // AI Hint state
  const [aiHint, setAiHint] = useState<string | null>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  
  // Local bid selection (before submitting)
  const [localBid, setLocalBid] = useState<Bid>({ quantity: 1, value: 2, playerId: pid });

  useEffect(() => {
    if (!roomId) return;
    const roomRef = getRoomRef(roomId);
    const unsubscribe = onValue(roomRef, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        setGameState(data);
        // Reset local bid to something valid when current bid changes
        if (data.currentBid) {
          setLocalBid({
            quantity: data.currentBid.quantity,
            value: data.currentBid.value,
            playerId: pid
          });
        } else {
          setLocalBid({ quantity: 1, value: 2, playerId: pid });
        }
      } else {
        setRoomId(null);
        setGameState(null);
      }
    });
    return () => unsubscribe();
  }, [roomId, pid]);

  const createRoom = async () => {
    const newRoomId = Math.floor(1000 + Math.random() * 9000).toString();
    const player: Player = {
      id: pid,
      dice: [],
      diceCount: INITIAL_DICE_COUNT,
      isReady: false,
      avatarId: Math.floor(Math.random() * 100)
    };
    const initialGameState: GameState = {
      roomId: newRoomId,
      phase: 'LOBBY',
      players: { [pid]: player },
      playerSequence: [pid],
      turnIndex: 0,
      currentBid: null,
    };
    await set(getRoomRef(newRoomId), initialGameState);
    setRoomId(newRoomId);
  };

  const joinRoom = async (code: string) => {
    const roomRef = getRoomRef(code);
    const snapshot = await get(roomRef);
    if (snapshot.exists()) {
      const data = snapshot.val() as GameState;
      if (!data.players[pid]) {
        const newPlayer: Player = {
          id: pid,
          dice: [],
          diceCount: INITIAL_DICE_COUNT,
          isReady: false,
          avatarId: Math.floor(Math.random() * 100)
        };
        await update(ref(db, `rooms/${code}/players`), { [pid]: newPlayer });
        await update(ref(db, `rooms/${code}`), { 
          playerSequence: [...data.playerSequence, pid] 
        });
      }
      setRoomId(code);
    }
  };

  const rollDice = (count: number) => {
    return Array.from({ length: count }, () => Math.floor(Math.random() * 6) + 1);
  };

  const startGame = async () => {
    if (!gameState) return;
    const updatedPlayers = { ...gameState.players };
    Object.keys(updatedPlayers).forEach(id => {
      updatedPlayers[id].dice = rollDice(updatedPlayers[id].diceCount);
    });
    
    await update(getRoomRef(gameState.roomId), {
      phase: 'PLAYING',
      players: updatedPlayers,
      currentBid: null,
      turnIndex: 0,
      lastAction: null
    });
  };

  const placeBid = async () => {
    if (!gameState || !isMyTurn) return;
    
    const current = gameState.currentBid;
    const isValid = !current || 
      (localBid.quantity > current.quantity) || 
      (localBid.quantity === current.quantity && localBid.value > current.value);

    if (!isValid) return;

    setAiHint(null);
    const nextTurn = (gameState.turnIndex + 1) % gameState.playerSequence.length;
    await update(getRoomRef(gameState.roomId), {
      currentBid: localBid,
      turnIndex: nextTurn,
      lastAction: { type: 'BID', playerId: pid }
    });
  };

  const callDudo = async () => {
    if (!gameState || !gameState.currentBid || !isMyTurn) return;

    const bid = gameState.currentBid;
    const allDice = Object.values(gameState.players).flatMap(p => p.dice);
    const count = allDice.filter(d => d === bid.value || d === 1).length;
    const success = count >= bid.quantity;
    
    setAiHint(null);
    const loserId = success ? pid : bid.playerId;
    const updatedPlayers = { ...gameState.players };
    updatedPlayers[loserId].diceCount -= 1;

    const activePlayers = Object.values(updatedPlayers).filter(p => p.diceCount > 0);
    if (activePlayers.length <= 1) {
      await update(getRoomRef(gameState.roomId), {
        phase: 'WON',
        winnerId: activePlayers[0]?.id || pid,
        players: updatedPlayers,
        lastAction: { 
          type: 'DUDO', 
          playerId: pid, 
          targetPlayerId: bid.playerId, 
          success,
          diceSnapshot: Object.fromEntries(Object.entries(gameState.players).map(([k, v]) => [k, v.dice]))
        }
      });
      return;
    }

    await update(getRoomRef(gameState.roomId), {
      phase: 'REVEALED',
      players: updatedPlayers,
      lastAction: { 
        type: 'DUDO', 
        playerId: pid, 
        targetPlayerId: bid.playerId, 
        success,
        diceSnapshot: Object.fromEntries(Object.entries(gameState.players).map(([k, v]) => [k, v.dice]))
      }
    });
  };

  const nextRound = async () => {
    if (!gameState) return;
    const updatedPlayers = { ...gameState.players };
    Object.keys(updatedPlayers).forEach(id => {
      if (updatedPlayers[id].diceCount > 0) {
        updatedPlayers[id].dice = rollDice(updatedPlayers[id].diceCount);
      } else {
        updatedPlayers[id].dice = [];
      }
    });

    const newSequence = gameState.playerSequence.filter(id => updatedPlayers[id].diceCount > 0);
    
    await update(getRoomRef(gameState.roomId), {
      phase: 'PLAYING',
      players: updatedPlayers,
      playerSequence: newSequence,
      currentBid: null,
      turnIndex: 0,
      lastAction: null
    });
  };

  // Gemini AI Hint logic for strategic depth
  const getAiHint = async () => {
    if (!gameState || !myPlayer) return;
    setIsAiLoading(true);
    setAiHint(null);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const prompt = `You are a master Liar's Dice (Dudo) strategist.
      Players left: ${gameState.playerSequence.length}
      My Dice: ${myPlayer.dice.join(', ')}
      Current Bid: ${gameState.currentBid ? `${gameState.currentBid.quantity} of ${gameState.currentBid.value}s` : 'None'}
      Rules: 1s (Aces) are wild.
      Analyze probabilities and suggest BID or DUDO. If BID, specify quantity and value.
      Keep it brief and competitive.`;
      
      const response = await ai.models.generateContent({
        model: 'gemini-3-pro-preview',
        contents: prompt,
      });
      setAiHint(response.text);
    } catch (err) {
      console.error(err);
      setAiHint("The Oracle is currently silent.");
    } finally {
      setIsAiLoading(false);
    }
  };

  const isMyTurn = gameState?.phase === 'PLAYING' && gameState.playerSequence[gameState.turnIndex] === pid;
  const myPlayer = gameState?.players[pid];

  if (!roomId) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-slate-900 p-6 space-y-8">
        <h1 className="text-6xl font-bold tracking-tighter text-blue-500 mb-8">DUDO</h1>
        <div className="flex flex-col space-y-4 w-full max-w-xs">
          <button onClick={createRoom} className="flex items-center justify-center p-6 bg-blue-600 rounded-2xl shadow-lg active:scale-95 transition-transform"><IconPlus /></button>
          <div className="relative">
            <input type="number" value={inputRoomId} onChange={(e) => setInputRoomId(e.target.value.slice(0, 4))} placeholder="0000" className="w-full p-6 text-center text-3xl font-mono bg-slate-800 rounded-2xl border-2 border-slate-700 focus:border-blue-500 outline-none"/>
            {inputRoomId.length === 4 && (
              <button onClick={() => joinRoom(inputRoomId)} className="absolute right-4 top-1/2 -translate-y-1/2 text-blue-500 active:scale-110 transition-transform"><IconCheck /></button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!gameState) return <div className="h-screen bg-slate-900" />;

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-white overflow-hidden p-4">
      <div className="flex justify-between items-center mb-6">
        <div className="text-2xl font-mono font-bold bg-slate-800 px-4 py-2 rounded-xl text-blue-400">#{gameState.roomId}</div>
        <button onClick={() => setRoomId(null)} className="p-2 text-slate-400"><IconExit /></button>
      </div>

      <div className="flex-1 relative flex flex-col items-center justify-center">
        <div className="grid grid-cols-3 gap-4 mb-8 w-full max-w-sm">
          {gameState.playerSequence.map((id, idx) => {
            const p = gameState.players[id];
            const isActive = gameState.phase === 'PLAYING' && gameState.turnIndex === idx;
            return (
              <div key={id} className={`flex flex-col items-center p-2 rounded-2xl border-2 transition-all ${isActive ? 'active-turn bg-slate-800 ring-2 ring-blue-500' : 'border-transparent bg-slate-900/50 opacity-60'}`}>
                <IconUser id={p.avatarId} />
                <div className="flex mt-1 space-x-1">
                  {Array.from({ length: p.diceCount }).map((_, i) => (<div key={i} className="w-1.5 h-3 bg-blue-500 rounded-full" />))}
                </div>
              </div>
            );
          })}
        </div>

        {gameState.phase === 'LOBBY' && (
          <div className="text-center">
            <div className="text-6xl mb-4 font-bold text-slate-700">{Object.keys(gameState.players).length}</div>
            {Object.keys(gameState.players).length >= 2 && pid === gameState.playerSequence[0] && (
              <button onClick={startGame} className="bg-green-600 p-6 rounded-full shadow-xl active:scale-95 transition-all"><IconPlay /></button>
            )}
          </div>
        )}

        {(gameState.phase === 'PLAYING' || gameState.phase === 'REVEALED') && (
          <div className="flex flex-col items-center justify-center h-48 w-full">
            {gameState.currentBid ? (
              <div className="flex items-center space-x-6 bg-slate-900/80 p-8 rounded-3xl border-b-4 border-blue-900 shadow-2xl scale-125">
                <span className="text-6xl font-bold text-blue-400">{gameState.currentBid.quantity}</span>
                <DiceIcon value={gameState.currentBid.value} size={60} />
              </div>
            ) : (
              <div className="text-slate-700 animate-pulse"><DiceIcon value={1} size={100} color="#1e293b" /></div>
            )}
            {gameState.phase === 'REVEALED' && gameState.lastAction?.diceSnapshot && (
              <div className="mt-8 grid grid-cols-5 gap-2 bg-slate-900/30 p-4 rounded-xl">
                {Object.entries(gameState.lastAction.diceSnapshot).flatMap(([pid, dice]) => dice).map((d, i) => (<DiceIcon key={i} value={d} size={28} />))}
              </div>
            )}
          </div>
        )}

        {gameState.phase === 'WON' && (
          <div className="flex flex-col items-center space-y-4 animate-bounce">
            <IconTrophy /><div className="text-2xl font-bold text-yellow-500">WINNER!</div><IconUser id={gameState.players[gameState.winnerId!]?.avatarId || 0} />
          </div>
        )}

        {aiHint && (
          <div className="absolute bottom-56 w-full max-w-sm bg-indigo-900/95 p-4 rounded-2xl text-xs border border-indigo-400 shadow-2xl z-20 backdrop-blur-md">
            <div className="flex justify-between items-center mb-1">
              <span className="font-bold text-indigo-200">AI STRATEGY:</span>
              <button onClick={() => setAiHint(null)} className="text-indigo-300">×</button>
            </div>
            {aiHint}
          </div>
        )}
      </div>

      <div className="flex flex-col justify-end pb-4">
        {gameState.phase === 'PLAYING' && isMyTurn && (
          <div className="flex flex-col space-y-4 mb-4">
            <div className="flex justify-between items-center bg-slate-900 p-4 rounded-3xl border-2 border-slate-800">
               <div className="flex items-center space-x-4">
                  <button onClick={() => setLocalBid(prev => ({...prev, quantity: Math.max(1, prev.quantity - 1)}))} className="p-3 bg-slate-800 rounded-full"><IconMinus /></button>
                  <span className="text-4xl font-bold w-12 text-center">{localBid.quantity}</span>
                  <button onClick={() => setLocalBid(prev => ({...prev, quantity: prev.quantity + 1}))} className="p-3 bg-slate-800 rounded-full"><IconPlus /></button>
               </div>
               <div className="h-8 w-[2px] bg-slate-800 mx-2" />
               <div className="flex items-center space-x-4">
                  <button onClick={() => setLocalBid(prev => ({...prev, value: prev.value === 1 ? 6 : prev.value - 1}))} className="p-3 bg-slate-800 rounded-full"><IconMinus /></button>
                  <DiceIcon value={localBid.value} size={48} />
                  <button onClick={() => setLocalBid(prev => ({...prev, value: prev.value === 6 ? 1 : prev.value + 1}))} className="p-3 bg-slate-800 rounded-full"><IconPlus /></button>
               </div>
            </div>
            <div className="flex space-x-4">
               {gameState.currentBid && (
                 <button onClick={callDudo} className="flex-1 bg-red-600/90 py-5 rounded-3xl shadow-lg active:scale-95 transition-all flex justify-center"><IconEye /></button>
               )}
               <button onClick={placeBid} className="flex-[2] bg-blue-600 py-5 rounded-3xl shadow-lg active:scale-95 transition-all flex justify-center"><IconCheck /></button>
               <button onClick={getAiHint} disabled={isAiLoading} className={`flex-1 bg-purple-600 py-5 rounded-3xl shadow-lg active:scale-95 transition-all flex justify-center items-center ${isAiLoading ? 'opacity-50 animate-pulse' : ''}`}>
                 <span className="text-[10px] font-extrabold uppercase tracking-widest">Hint</span>
               </button>
            </div>
          </div>
        )}

        {gameState.phase === 'REVEALED' && (
          <button onClick={nextRound} className="w-full bg-blue-600 py-6 rounded-3xl shadow-lg active:scale-95 transition-all mb-4 flex justify-center"><IconPlay /></button>
        )}

        {gameState.phase !== 'LOBBY' && gameState.phase !== 'WON' && myPlayer && myPlayer.diceCount > 0 && (
          <div className="flex justify-center items-center h-24">
            <div className="relative">
              {cupOpen && (
                <div className="absolute -top-16 left-1/2 -translate-x-1/2 flex space-x-2 bg-slate-800 p-3 rounded-2xl border-2 border-blue-500 shadow-2xl">
                  {myPlayer.dice.map((d, i) => (<DiceIcon key={i} value={d} size={32} />))}
                </div>
              )}
              <button onClick={() => setCupOpen(!cupOpen)} className={`p-6 rounded-full transition-all ${cupOpen ? 'bg-blue-600 scale-110' : 'bg-slate-800 hover:bg-slate-700'}`}><IconCup open={cupOpen} /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;