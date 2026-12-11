const http = require('http');
const fs = require('fs');
const path = require('path');
const { gerarPuzzle } = require('./sudoku');
const { WebSocketServer } = require('ws');

const TIPOS = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',

    '.otf': 'font/otf',
    '.ttf': 'font/ttf',
    '.woff2': 'font/woff2',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',

};

const JANELA_MS = 2000;   // tempo de uma jogada "pendente" esperando conflito
const CASAS_VAZIAS = 40;  // para testar rápido, troque por 5

// ---------- salas ----------
// sala = {
//   senha, jogadores, status ('esperando' | 'contagem' | 'jogando' | 'fim'),
//   puzzle, solucao,
//   celulas[pos]   = null ou { valor, cor, em }   (em = ms desde o início)
//   pendentes[pos] = { valor, cor, em, timer }
//   conflitos, revanche, inicioEm, fimEm, timerContagem
// }
const salas = {};

function gerarSenha() {
    const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let senha;
    do {
        senha = '';
        for (let i = 0; i < 4; i++) {
            senha += letras[Math.floor(Math.random() * letras.length)];
        }
    } while (salas[senha]);
    return senha;
}

function enviar(ws, objeto) {
    ws.send(JSON.stringify(objeto));
}

function enviarParaSala(sala, objeto) {
    sala.jogadores.forEach((j) => enviar(j, objeto));
}

function enviarStatus(sala) {
    enviarParaSala(sala, { tipo: 'status', status: sala.status });
}

// quantas casas uma cor preencheu (certas ou erradas, ninguém sabe)
function contar(sala, cor) {
    return sala.celulas.filter((c) => c && c.cor === cor).length;
}

function enviarPlacar(sala) {
    enviarParaSala(sala, {
        tipo: 'placar',
        jogadores: sala.jogadores.map((j) => ({ cor: j.cor, preenchidas: contar(sala, j.cor) })),
    });
}

// manda o tabuleiro (e a cor) para um jogador
function enviarSala(sala, ws) {
    enviar(ws, { tipo: 'sala', senha: sala.senha, puzzle: sala.puzzle, cor: ws.cor });
}

function limparPendentes(sala) {
    Object.values(sala.pendentes || {}).forEach((p) => clearTimeout(p.timer));
}

// deixa a sala pronta para uma partida nova (puzzle novo, tudo zerado)
function zerar(sala) {
    limparPendentes(sala);
    clearTimeout(sala.timerContagem);
    const { puzzle, solucao } = gerarPuzzle(CASAS_VAZIAS);
    sala.puzzle = puzzle;
    sala.solucao = solucao;
    sala.celulas = Array(81).fill(null);
    sala.pendentes = {};
    sala.conflitos = { azul: 0, vermelho: 0 };
    sala.revanche = [];
    sala.status = 'esperando';
    sala.inicioEm = 0;
    sala.fimEm = 0;
}

// contagem 3, 2, 1 e depois começa
function comecarContagem(sala) {
    sala.status = 'contagem';
    let n = 3;
    const passo = () => {
        if (n > 0) {
            enviarParaSala(sala, { tipo: 'status', status: 'contagem', contagem: n });
            n--;
            sala.timerContagem = setTimeout(passo, 1000);
        } else {
            sala.status = 'jogando';
            sala.inicioEm = Date.now();
            enviarStatus(sala);
        }
    };
    passo();
}

// a partida acaba quando não sobra nenhuma casa vazia
function terminou(sala) {
    return sala.puzzle.every((numero, pos) => numero !== 0 || sala.celulas[pos] !== null);
}

// só aqui o servidor compara com a solução
function apurar(sala) {
    const r = {
        azul: { certas: 0, erradas: 0, conflitos: sala.conflitos.azul, soma: 0 },
        vermelho: { certas: 0, erradas: 0, conflitos: sala.conflitos.vermelho, soma: 0 },
    };

    sala.celulas.forEach((celula, pos) => {
        if (celula === null) return;
        const lado = r[celula.cor];
        if (celula.valor === sala.solucao[pos]) {
            lado.certas++;
            lado.soma += celula.em; // quando acertou, em ms desde o início
        } else {
            lado.erradas++;
        }
    });

    ['azul', 'vermelho'].forEach((cor) => {
        const lado = r[cor];
        lado.pontos = lado.certas - lado.erradas - lado.conflitos;
        lado.tempoMedio = lado.certas > 0 ? Math.round(lado.soma / lado.certas) : null;
        delete lado.soma;
    });

    let vencedor = 'empate';
    let desempate = false;
    if (r.azul.pontos !== r.vermelho.pontos) {
        vencedor = r.azul.pontos > r.vermelho.pontos ? 'azul' : 'vermelho';
    } else if (
        r.azul.tempoMedio !== null &&
        r.vermelho.tempoMedio !== null &&
        r.azul.tempoMedio !== r.vermelho.tempoMedio
    ) {
        // empate em pontos: vence quem acertou, em média, mais cedo
        vencedor = r.azul.tempoMedio < r.vermelho.tempoMedio ? 'azul' : 'vermelho';
        desempate = true;
    }

    return {
        tipo: 'fim',
        azul: r.azul,
        vermelho: r.vermelho,
        vencedor,
        desempate,
        duracao: sala.fimEm - sala.inicioEm,
    };
}

function terminarPartida(sala) {
    sala.status = 'fim';
    sala.fimEm = Date.now();
    enviarParaSala(sala, apurar(sala));
}

// a janela acabou sem conflito: a jogada vira definitiva
function confirmar(sala, pos) {
    const p = sala.pendentes[pos];
    if (!p || sala.status !== 'jogando') return;
    delete sala.pendentes[pos];
    sala.celulas[pos] = { valor: p.valor, cor: p.cor, em: p.em };
    enviarParaSala(sala, { tipo: 'jogada', pos, valor: p.valor, cor: p.cor });
    enviarPlacar(sala);
    if (terminou(sala)) terminarPartida(sala);
}

// ---------- servidor de arquivos ----------
const servidor = http.createServer((req, res) => {
    const url = req.url === '/' ? '/index.html' : req.url;
    const arquivo = path.join(__dirname, 'public', url);

    fs.readFile(arquivo, (erro, dado) => {
        if (erro) {
            res.writeHead(404);
            return res.end('Nao encontrado');
        }
        res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arquivo)] || 'text/plain' });
        res.end(dado);
    });
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server: servidor });

wss.on('connection', (ws) => {
    ws.sala = null;
    ws.cor = null;

    ws.on('message', (dados) => {
        const msg = JSON.parse(dados.toString());

        if (msg.tipo === 'criar') {
            const senha = gerarSenha();
            const sala = { senha, jogadores: [ws] };
            zerar(sala);
            salas[senha] = sala;
            ws.sala = senha;
            ws.cor = 'azul'; // quem cria é azul
            enviarSala(sala, ws);
            enviarPlacar(sala);
            enviarStatus(sala);
        }

        else if (msg.tipo === 'entrar') {
            const senha = String(msg.senha).trim().toUpperCase();
            const sala = salas[senha];
            if (!sala) return enviar(ws, { tipo: 'erro', texto: 'Sala não encontrada' });
            if (sala.jogadores.length >= 2) return enviar(ws, { tipo: 'erro', texto: 'Sala cheia' });
            sala.jogadores.push(ws);
            ws.sala = senha;
            // fica com a cor que o outro jogador não está usando
            ws.cor = sala.jogadores[0].cor === 'azul' ? 'vermelho' : 'azul';
            enviarSala(sala, ws);
            enviarPlacar(sala);
            comecarContagem(sala); // com 2 jogadores, a partida começa
        }

        else if (msg.tipo === 'jogar') {
            const sala = salas[ws.sala];
            if (!sala || sala.status !== 'jogando') return;
            const { pos, valor } = msg;

            if (!Number.isInteger(valor) || valor < 1 || valor > 9) return;
            if (sala.puzzle[pos] !== 0) return;     // casa que veio no puzzle
            if (sala.celulas[pos] !== null) return; // casa já confirmada

            const pendente = sala.pendentes[pos];
            if (pendente && pendente.cor === ws.cor) return; // já é uma tentativa sua

            if (pendente) {
                // o outro jogador já estava nessa casa: CONFLITO
                clearTimeout(pendente.timer);
                delete sala.pendentes[pos];
                sala.conflitos.azul++;
                sala.conflitos.vermelho++;
                enviarParaSala(sala, { tipo: 'conflito', pos });
                return;
            }

            // jogada nova: fica pendente e só quem jogou vê
            sala.pendentes[pos] = {
                valor,
                cor: ws.cor,
                em: Date.now() - sala.inicioEm, // quando foi digitado
                timer: setTimeout(() => confirmar(sala, pos), JANELA_MS),
            };
            enviar(ws, { tipo: 'pendente', pos, valor, cor: ws.cor });
        }

        else if (msg.tipo === 'revanche') {
            const sala = salas[ws.sala];
            if (!sala || sala.status !== 'fim') return;
            if (!sala.revanche.includes(ws)) sala.revanche.push(ws);

            if (sala.jogadores.length === 2 && sala.revanche.length === 2) {
                // os dois toparam: puzzle novo e contagem
                zerar(sala);
                sala.jogadores.forEach((j) => enviarSala(sala, j));
                enviarPlacar(sala);
                comecarContagem(sala);
            } else {
                // avisa o outro que alguém quer jogar de novo
                sala.jogadores
                    .filter((j) => j !== ws)
                    .forEach((j) => enviar(j, { tipo: 'aviso', texto: 'O adversário quer jogar de novo!' }));
            }
        }
    });

    ws.on('close', () => {
        const sala = salas[ws.sala];
        if (!sala) return;
        sala.jogadores = sala.jogadores.filter((j) => j !== ws);

        if (sala.jogadores.length === 0) {
            limparPendentes(sala);
            clearTimeout(sala.timerContagem);
            delete salas[ws.sala];
            return;
        }

        // sobrou um jogador: volta para a espera com um tabuleiro novo
        zerar(sala);
        sala.jogadores.forEach((j) => enviarSala(sala, j));
        enviarPlacar(sala);
        enviarStatus(sala);
        enviarParaSala(sala, { tipo: 'aviso', texto: 'O adversário saiu. Aguardando alguém entrar.' });
    });
});

const PORTA = process.env.PORT || 3000;
servidor.listen(PORTA, () => console.log('Rodando na porta ' + PORTA));