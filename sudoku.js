// sudoku.js


function embaralhar(lista){
    for(let i = lista.length - 1; i > 0; i --){
        const j = Math.floor(Math.random() * (i + 1));
        [lista[i], lista[j]] = [lista[j], lista[i]];
    }
    return lista;
}

// gera tabuleiro
function gerarSolucao() {
    const digitos = embaralhar ([ 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const grupo = () => embaralhar ([0, 1, 2]);

    const linhas = [];
    const colunas = [];
    for ( const g of grupo()) for (const i of grupo()) linhas.push(g * 3 + i);
    for (const g of grupo()) for (const i of grupo()) colunas.push(g * 3 + i);

    const solucao = [];
    for (const l of linhas) {
        for (const c of colunas) {
            solucao.push(digitos[(l * 3 + Math.floor(l / 3) + c) % 9]);

        }
    }
    return solucao;
}

// esconde algumas casas 
function gerarPuzzle(casasVazias = 40) {
    const solucao = gerarSolucao();
    const puzzle = [...solucao];
    const posicoes = embaralhar([...Array(81).keys()]);
    for (let i = 0; i < casasVazias; i++) {
        puzzle[posicoes[i]] = 0;
    }
    return { puzzle, solucao };
}

module.exports = { gerarPuzzle };