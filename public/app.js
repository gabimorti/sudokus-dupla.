const tabuleiro = document.querySelector('#tabuleiro');
const casas = [];
let selecionada = null;
let minhaCor = null;
let statusAtual = 'esperando';
let inicioLocal = 0;
let relogio = null;

// ---------- conexão com o servidor ----------
const protocolo = location.protocol === 'https:' ? 'wss://' : 'ws://';
const ws = new WebSocket(protocolo + location.host);

ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);

    if (msg.tipo === 'sala') {
        // tabuleiro novo (primeira vez, jogar de novo, ou adversário saiu)
        minhaCor = msg.cor;
        reiniciarTabuleiro();
        mostrarPuzzle(msg.puzzle);
        document.querySelector('#senha-sala').textContent = 'sala: ' + msg.senha;
        document.querySelector('#inicio').classList.add('escondido');
        tabuleiro.classList.remove('escondido');
    } else if (msg.tipo === 'status') {
        mostrarStatus(msg);
    } else if (msg.tipo === 'pendente') {
        escreverJogada(msg.pos, msg.valor, msg.cor);
        casas[msg.pos].classList.add('pendente'); // minha jogada, esperando conflito
    } else if (msg.tipo === 'jogada') {
        escreverJogada(msg.pos, msg.valor, msg.cor);
    } else if (msg.tipo === 'conflito') {
        limparCasa(msg.pos);
        mostrarAviso('Conflito! Vocês escolheram a mesma casa: -1 ponto para cada um.');
    } else if (msg.tipo === 'placar') {
        mostrarPlacar(msg.jogadores);
    } else if (msg.tipo === 'fim') {
        mostrarFim(msg);
    } else if (msg.tipo === 'aviso') {
        mostrarAviso(msg.texto);
    } else if (msg.tipo === 'erro') {
        alert(msg.texto);
    }
};

document.querySelector('#btn-criar').onclick = () => {
    ws.send(JSON.stringify({ tipo: 'criar' }));
};

document.querySelector('#btn-entrar').onclick = () => {
    const senha = document.querySelector('#senha').value;
    ws.send(JSON.stringify({ tipo: 'entrar', senha }));
};

// apertar Enter no campo da senha também entra na sala
document.querySelector('#senha').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.querySelector('#btn-entrar').click();
});

document.querySelector('#btn-revanche').onclick = () => {
    ws.send(JSON.stringify({ tipo: 'revanche' }));
    const botao = document.querySelector('#btn-revanche');
    botao.disabled = true;
    botao.textContent = 'aguardando o oponente...';
};

// ---------- tabuleiro ----------
for (let pos = 0; pos < 81; pos++) {
    const botao = document.createElement('button');
    botao.className = 'casa';

    // linhas grossas entre os blocos 3x3
    const linha = Math.floor(pos / 9);
    const coluna = pos % 9;
    if (coluna === 2 || coluna === 5) botao.classList.add('borda-d');
    if (linha === 2 || linha === 5) botao.classList.add('borda-b');

    botao.onclick = () => {
        selecionada = pos;
        pintar();
    };
    tabuleiro.appendChild(botao);
    casas.push(botao);
}

function pintar() {
    casas.forEach((botao, pos) => {
        botao.classList.toggle('selecionada', pos === selecionada);
    });
}

function reiniciarTabuleiro() {
    casas.forEach((botao) => {
        botao.textContent = '';
        botao.classList.remove('dado', 'azul', 'vermelho', 'pendente', 'selecionada');
    });
    selecionada = null;
    pararRelogio();
    document.querySelector('#tempo').textContent = '00:00';
    document.querySelector('#resultado').textContent = '';
    document.querySelector('#tabela').classList.add('escondido');
    document.querySelector('#medalha').classList.add('escondido');
    const revanche = document.querySelector('#btn-revanche');
    revanche.classList.add('escondido');
    revanche.disabled = false;
    revanche.textContent = 'jogar de novo';
}

function mostrarPuzzle(puzzle) {
    puzzle.forEach((numero, pos) => {
        if (numero !== 0) {
            casas[pos].textContent = numero;
            casas[pos].classList.add('dado');
        }
    });
}

// a cor vem da JOGADA, não de quem está olhando
function escreverJogada(pos, valor, cor) {
    casas[pos].textContent = valor;
    casas[pos].classList.remove('pendente');
    casas[pos].classList.add(cor);
}

function limparCasa(pos) {
    casas[pos].textContent = '';
    casas[pos].classList.remove('azul', 'vermelho', 'pendente');
}

// ---------- status e relógio ----------
function mostrarStatus(msg) {
    statusAtual = msg.status;
    const el = document.querySelector('#status');
    if (msg.status === 'esperando') {
        el.textContent = 'aguardando o outro jogador...';
    } else if (msg.status === 'contagem') {
        el.textContent = 'começa em ' + msg.contagem + '...';
    } else if (msg.status === 'jogando') {
        el.textContent = 'valendo!';
        iniciarRelogio();
    }
}

function formatarTempo(ms) {
    const s = Math.floor(ms / 1000);
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

function iniciarRelogio() {
    pararRelogio();
    inicioLocal = Date.now();
    relogio = setInterval(() => {
        document.querySelector('#tempo').textContent = formatarTempo(Date.now() - inicioLocal);
    }, 250);
}

function pararRelogio() {
    clearInterval(relogio);
}

// ---------- placar, avisos e fim ----------
// "voce" sempre aparece com a MINHA cor e "oponente" com a cor do outro jogador
function mostrarPlacar(jogadores) {
    const outraCor = minhaCor === 'azul' ? 'vermelho' : 'azul';
    const eu = jogadores.find((j) => j.cor === minhaCor);
    const outro = jogadores.find((j) => j.cor === outraCor);

    const voce = document.querySelector('#placar-voce');
    const oponente = document.querySelector('#placar-oponente');
    voce.className = minhaCor;
    oponente.className = outraCor;
    voce.textContent = 'você: ' + (eu ? eu.preenchidas : 0);
    oponente.textContent = 'oponente: ' + (outro ? outro.preenchidas : 'aguardando');
}

function mostrarAviso(texto) {
    const el = document.querySelector('#aviso');
    el.textContent = texto;
    clearTimeout(mostrarAviso.timer);
    mostrarAviso.timer = setTimeout(() => (el.textContent = ''), 3500);
}

function mostrarFim(msg) {
    statusAtual = 'fim';
    pararRelogio();
    document.querySelector('#tempo').textContent = formatarTempo(msg.duracao);
    document.querySelector('#status').textContent = 'fim de jogo!';

    const outraCor = minhaCor === 'azul' ? 'vermelho' : 'azul';
    const eu = msg[minhaCor];
    const outro = msg[outraCor];

    // erros = casas erradas + conflitos (pontos = certas - erros)
    document.querySelector('#pontos-voce').textContent = eu.pontos;
    document.querySelector('#erros-voce').textContent = eu.erradas + eu.conflitos;
    document.querySelector('#pontos-oponente').textContent = outro.pontos;
    document.querySelector('#erros-oponente').textContent = outro.erradas + outro.conflitos;
    document.querySelector('#tabela').classList.remove('escondido');

    let textoMedalha = 'empate!';
    if (msg.vencedor !== 'empate') {
        textoMedalha = msg.vencedor === minhaCor ? 'você\nganhou!' : 'voce\nperdeu';
    }
    document.querySelector('#medalha-texto').textContent = textoMedalha;
    document.querySelector('#medalha').classList.remove('escondido');

    let detalhe = 'tempo total: ' + formatarTempo(msg.duracao);
    if (msg.desempate) detalhe += '\nempate em pontos: venceu quem acertou, em média, mais cedo';
    document.querySelector('#resultado').textContent = detalhe;

    document.querySelector('#btn-revanche').classList.remove('escondido');
}

// ---------- teclado ----------
document.addEventListener('keydown', (e) => {
    if (statusAtual !== 'jogando') return;
    if (selecionada === null) return;
    if (casas[selecionada].textContent !== '') return; // casa já preenchida
    if (/^[1-9]$/.test(e.key)) {
        ws.send(JSON.stringify({ tipo: 'jogar', pos: selecionada, valor: Number(e.key) }));
    }
});