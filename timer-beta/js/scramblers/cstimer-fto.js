/* Adapted from csTimer (https://github.com/cs0x7f/cstimer) - GPL-3.0 */
"use strict";

var grouplib = (function(rn) {

	function permMult(permA, permB) { // different from cube mult
		var ret = [];
		for (var i = 0; i < permA.length; i++) {
			ret[i] = permB[permA[i]];
		}
		return ret;
	}

	function permInv(perm) {
		var ret = [];
		for (var i = 0; i < perm.length; i++) {
			ret[perm[i]] = i;
		}
		return ret;
	}

	function permCmp(perm1, perm2) {
		if (perm1.length != perm2.length) {
			return perm1.length - perm2.length;
		}
		for (var i = perm1.length - 1; i >= 0; i--) {
			if (perm1[i] != perm2[i]) {
				return perm1[i] - perm2[i];
			}
		}
		return 0;
	}

	function SchreierSims(gen, shuffle) {
		if (gen.sgs) {
			this.copy(gen);
			return;
		}
		this.sgs = [];
		this.sgsi = [];
		this.t2i = [];
		this.i2t = [];
		this.keyIdx = [];
		this.Tk = [];
		this.e = [];
		var n = gen[0].length;
		for (var i = 0; i < n; i++) {
			this.e[i] = i;
		}
		for (var i = 0; i < n; i++) {
			this.sgs.push([]);
			this.sgsi.push([]);
			this.t2i.push([]);
			this.i2t.push([i]);
			this.Tk.push([]);
			this.sgs[i][i] = this.e;
			this.sgsi[i][i] = this.e;
			this.t2i[i][i] = 0;
		}
		this.extend(gen, shuffle);
	}

	SchreierSims.prototype.extend = function(gen, shuffle) {
		for (var i = 0; i < gen.length; i++) {
			var g = gen[i];
			if (shuffle) {
				g = permMult(permMult(permInv(shuffle), g), shuffle);
			}
			if (this.isMember(g) < 0) {
				this.knutha(this.e.length - 1, g);
			}
		}
	}

	SchreierSims.prototype.copy = function(obj) {
		this.sgs = [];
		this.sgsi = [];
		this.t2i = [];
		this.i2t = [];
		this.keyIdx = obj.keyIdx.slice();
		this.Tk = [];
		this.e = obj.e;
		var n = this.e.length;
		for (var i = 0; i < n; i++) {
			this.sgs[i] = obj.sgs[i].slice();
			this.sgsi[i] = obj.sgsi[i].slice();
			this.t2i[i] = obj.t2i[i].slice();
			this.i2t[i] = obj.i2t[i].slice();
			this.Tk[i] = obj.Tk[i].slice();
		}
	}

	SchreierSims.prototype.toKeyIdx = function(perm) {
		var ret = [];
		perm = perm || this.e;
		for (var i = 0; i < this.keyIdx.length; i++) {
			ret[i] = perm[this.keyIdx[i]];
		}
		return ret;
	}

	SchreierSims.prototype.isMember = function(p, depth) {
		depth = depth || 0;
		var idx = 0;
		var ps = [];
		for (var i = p.length - 1; i >= depth; i--) {
			var j = p[i];
			for (var k = 0; k < ps.length; k++) {
				j = ps[k][j];
			}
			if (j !== i) {
				if (!this.sgs[i][j]) {
					return -1;
				}
				ps.push(this.sgsi[i][j]);
			}
			idx = idx * this.i2t[i].length + this.t2i[i][j];
		}
		return idx;
	}

	SchreierSims.prototype.isSubgroupMemberByKey = function(permKey, sgsH) {
		var idx = 0;
		var ps = [];
		for (var ii = 0; ii < this.keyIdx.length; ii++) {
			var i = this.keyIdx[ii];
			var j = permKey[ii];
			for (var k = 0; k < ps.length; k++) {
				j = ps[k][j];
			}
			if (j !== i) {
				if (!sgsH.sgs[i][j]) {
					return -1;
				}
				ps.push(sgsH.sgsi[i][j]);
			}
			idx = idx * sgsH.i2t[i].length + sgsH.t2i[i][j];
		}
		return idx;
	}

	SchreierSims.prototype.knutha = function(k, p) {
		this.Tk[k].push(p);
		for (var i = 0; i < this.sgs[k].length; i++) {
			if (this.sgs[k][i]) {
				this.knuthb(k, permMult(this.sgs[k][i], p));
			}
		}
	}

	SchreierSims.prototype.knuthb = function(k, p) {
		var j = p[k];
		if (!this.sgs[k][j]) {
			this.sgs[k][j] = p;
			this.sgsi[k][j] = permInv(p);
			this.t2i[k][j] = this.i2t[k].length;
			this.i2t[k].push(j);
			if (this.i2t[k].length == 2) {
				this.keyIdx.push(k);
				this.keyIdx.sort(function(a, b) { return b - a; });
			}
			for (var i = 0; i < this.Tk[k].length; i++) {
				this.knuthb(k, permMult(p, this.Tk[k][i]));
			}
			return;
		}
		var p2 = permMult(p, this.sgsi[k][j]);
		if (this.isMember(p2) < 0) {
			this.knutha(k - 1, p2);
		}
	}

	SchreierSims.prototype.size = function(accuracy) {
		var n = this.sgs.length;
		var size = accuracy ? BigInt(1) : 1;
		for (var j = 0; j < n; j++) {
			size *= accuracy ? BigInt(this.i2t[j].length) : this.i2t[j].length;
		}
		return size;
	}

	SchreierSims.prototype.minElem = function(p, depth) {
		p = permInv(p);
		for (var ii = 0; ii < this.keyIdx.length; ii++) {
			var i = this.keyIdx[ii];
			var maxi = p[i];
			var j = i;
			for (var k = 1; k < this.i2t[i].length; k++) {
				var m = this.i2t[i][k];
				if (p[m] > maxi) {
					maxi = p[m];
					j = m;
				}
			}
			if (j !== i) {
				p = permMult(this.sgs[i][j], p);
			}
		}
		return permInv(p);
	}

	/*
	// to enumerate perm[depth]
	// checkFunction(depth + 1, perm): perm[depth + 1] is set
	// callback(perm), return true if break
	SchreierSims.prototype.backtrack = function(depth, perm, callback, checkFunc) {
		while (depth >= 1 && this.i2t[depth].length == 1) { // skip redaudant base
			depth--;
		}
		if (!checkFunc(depth + 1, perm)) {
			return;
		}
		if (depth == 0) {
			return callback(perm);
		}
		for (var jj = 0; jj < this.i2t[depth].length; jj++) {
			var j = this.i2t[depth][jj];
			var ret = this.backtrack(depth - 1,
				permMult(this.sgs[depth][j], perm), callback, checkFunc);
			if (ret) {
				return ret;
			}
		}
	}
	*/

	// list all coset representative of subH in G, algorithm in Handbook of Computational Group Theory, pp128
	SchreierSims.prototype.listCoset = function(subH) {
		var cosetReps = [this.e.slice()];
		var targetSize = 1;
		out: for (var ii = this.keyIdx.length - 1; ii >= 0; ii--) {
			var i = this.keyIdx[ii];
			if (this.i2t[i].length == subH.i2t[i].length) { // no new coset
				continue;
			}
			targetSize *= this.i2t[i].length;
			targetSize /= subH.i2t[i].length;
			for (var ci = 0, len = cosetReps.length; ci < len; ci++) {
				var coset = cosetReps[ci];
				expand: for (var jj = 1; jj < this.i2t[i].length; jj++) {
					var j = this.i2t[i][jj];
					var newCoset = permMult(coset, this.sgs[i][j]);
					for (var ss = 1; ss < subH.i2t[i].length; ss++) {
						if (newCoset[subH.i2t[i][ss]] > j) {
							continue expand;
						}
					}
					cosetReps.push(newCoset);
					if (cosetReps.length >= targetSize) {
						continue out;
					}
				}
			}
			console.log('[grouplib] listCoset ERROR, Not enough coset representatives');
		}
		return cosetReps;
	}

	SchreierSims.prototype.rndElem = function() {
		var perm = this.e.slice();
		for (var i = this.e.length - 1; i >= 0; i--) {
			var cnt = 0;
			var p = 0;
			for (var j = 0; j <= i; j++) {
				if (!this.sgs[i][j]) {
					continue;
				}
				if (rn(++cnt) < 1) {
					p = j;
				}
			}
			if (p !== i) {
				perm = permMult(perm, this.sgsi[i][p]);
			}
		}
		return perm;
	}

	function CanonSeqGen(gens) {
		this.gens = gens;
		this.glen = gens.length;
		this.trieNodes = [null];
		this.trieNodes.push([]);
		this.skipSeqs = [];
	}

	CanonSeqGen.prototype.addSkipSeq = function(seq) {
		this.skipSeqs.push(seq.slice());
		var node = 1;
		for (var i = 0; i < seq.length; i++) {
			var next = ~~this.trieNodes[node][seq[i]];
			if (next == -1) {
				return;
			}
			if (i == seq.length - 1) {
				this.trieNodes[node][seq[i]] = -1;
				break;
			}
			if (next <= 0) { // empty node, create a new node
				next = this.trieNodes.length;
				this.trieNodes.push([]);
				this.trieNodes[node][seq[i]] = next;
				for (var m = 0; m < this.glen; m++) {
					this.updateNext(seq.slice(0, i + 1).concat(m));
				}
			}
			node = next;
		}
	}

	CanonSeqGen.prototype.traversalTrie = function(node, seq, callback) {
		if (node <= 0) {
			return;
		}
		for (var i = 0; i < this.glen; i++) {
			seq.push(i);
			this.traversalTrie(~~this.trieNodes[node][i], seq, callback)
			seq.pop();
		}
		callback(node, seq);
	}

	CanonSeqGen.prototype.updateNext = function(seq) {
		var node = 1;
		for (var i = 0; i < seq.length; i++) {
			var next = ~~this.trieNodes[node][seq[i]];
			if (next == 0) {
				next = this.updateNext(seq.slice(1, i + 1));
				next = next > 0 ? ~next : next;
				this.trieNodes[node][seq[i]] = next;
			}
			if (next == -1) {
				return -1;
			} else if (next < 0) {
				next = ~next;
			}
			node = next;
		}
		return node;
	}

	CanonSeqGen.prototype.refillNext = function() {
		// clear next nodes
		this.traversalTrie(1, [], (node, seq) => {
			for (var i = 0; i < this.glen; i++) {
				var next = ~~this.trieNodes[node][i];
				if (next != -1 && next <= node) { // skip or to sub-trie
					this.trieNodes[node][i] = 0;
				}
			}
		});
		// calculate next nodes
		this.traversalTrie(1, [], (node, seq) => {
			for (var i = 0; i < this.glen; i++) {
				if ((i & 0x1f) == 0) {
					this.trieNodes[node][this.glen + (i >> 5)] = 0;
				}
				var next = ~~this.trieNodes[node][i];
				if (next != -1 && next <= node) { // skip or to sub-trie
					this.updateNext(seq.concat(i));
				}
				if (~~this.trieNodes[node][i] == -1) {
					this.trieNodes[node][this.glen + (i >> 5)] |= 1 << (i & 0x1f);
				}
			}
		});
	}

	CanonSeqGen.prototype.countSeq = function(depth, accuracy) {
		var ZERO = accuracy ? BigInt(0) : 0;
		var counts = accuracy ? [BigInt(0), BigInt(1)] : [0, 1];
		var ret = accuracy ? [BigInt(0), BigInt(1)] : [1];
		for (var d = 0; d < depth; d++) {
			var newCounts = [];
			var depthCnt = ZERO;
			for (var node = 1; node < this.trieNodes.length; node++) {
				var curCount = counts[node] || ZERO;
				if (curCount == 0) {
					continue;
				}
				for (var i = 0; i < this.glen; i++) {
					var next = ~~this.trieNodes[node][i];
					if (next != -1) {
						next = next < 0 ? ~next : next;
						newCounts[next] = (newCounts[next] || ZERO) + curCount;
						depthCnt += curCount;
					}
				}
			}
			counts = newCounts;
			ret.push(depthCnt);
		}
		return ret;
	}

	CanonSeqGen.prototype.countSeqMove = function(depth, moveTable, initState) {
		var counts = [];
		counts[initState * this.trieNodes.length + 1 - 1] = 1;
		var ret = [];
		for (var d = 0; d < depth; d++) {
			var newCounts = [];
			var depthCnts = [];
			var depthCnt = 0;
			for (var state = 0; state < moveTable[0].length; state++) {
				for (var node = 1; node < this.trieNodes.length; node++) {
					var curCount = counts[state * this.trieNodes.length + node - 1] || 0;
					if (curCount == 0) {
						continue;
					}
					for (var i = 0; i < this.glen; i++) {
						var next = ~~this.trieNodes[node][i];
						if (next != -1) {
							next = next < 0 ? ~next : next;
							var newState = moveTable[i][state];
							var idx = newState * this.trieNodes.length + next - 1;
							newCounts[idx] = (newCounts[idx] || 0) + curCount;
							depthCnts[newState] = (depthCnts[newState] || 0) + curCount;
							depthCnt += curCount;
						}
					}
				}
			}
			counts = newCounts;
			ret.push(depthCnts, depthCnt);
		}
		return ret;
	}

	CanonSeqGen.prototype.initTrie = function(depth) {
		this.trieNodes = [null];
		this.trieNodes.push([]);
		this.refillNext();
		var e = [];
		for (var i = 0; i < this.gens[0].length; i++) {
			e[i] = i;
		}
		var visited = new Map();
		for (var seqlen = 0; seqlen <= depth; seqlen++) {
			this.searchSkip(e, seqlen, [], 1, visited);
			this.refillNext();
		}
	}

	CanonSeqGen.prototype.searchSkip = function(perm, maxl, seq, node, visited) {
		if (maxl == 0) {
			var key = String.fromCharCode.apply(null, perm);
			if (visited.has(key)) {
				// console.log('find skip seq', seq, 'replaced by', visited.get(key));
				this.addSkipSeq(seq);
			} else {
				visited.set(key, seq.slice());
			}
			return;
		}
		for (var i = 0; i < this.glen; i++) {
			var next = this.trieNodes[node][i];
			if (next == -1) {
				continue;
			} else if (next < 0) {
				next = ~next;
			}
			var gen = this.gens[i];
			var permNew = permMult(gen, perm);
			seq.push(i);
			this.searchSkip(permNew, maxl - 1, seq, next, visited);
			seq.pop();
		}
	}

	/*
	CanonSeqGen.prototype.finalize = function() {
		var diff = [];
		for (var i = 1; i < this.trieNodes.length; i++) {
			diff[i] = [];
		}
		var changed = true;
		while (changed) {
			changed = false;
			for (var node1 = 1; node1 < this.trieNodes.length; node1++) {
				for (var node2 = 1; node2 < node1; node2++) {
					if (diff[node1][node2]) {
						continue;
					}
					for (var i = 0; i < this.glen; i++) {
						var next1 = ~~this.trieNodes[node1][i];
						var next2 = ~~this.trieNodes[node2][i];
						if (next1 == -1 && next2 == -1) {
							continue;
						}
						if ((next1 == -1) != (next2 == -1)) {
							diff[node1][node2] = true;
							changed = true;
							break;
						}
						next1 ^= next1 >> 31;
						next2 ^= next2 >> 31;
						if (next1 != next2 && diff[Math.max(next1, next2)][Math.min(next1, next2)]) {
							diff[node1][node2] = true;
							changed = true;
							break;
						}
					}
				}
			}
		}
		var nodeMap = [0];
		var idx = 1;
		for (var i = 1; i < this.trieNodes.length; i++) {
			nodeMap[i] = i;
			for (var j = 1; j < i; j++) {
				if (!diff[i][j]) {
					nodeMap[i] = nodeMap[j];
				}
			}
			if (nodeMap[i] == i) {
				nodeMap[i] = idx;
				idx++;
			}
		}
		for (var node = 1; node < this.trieNodes.length; node++) {
			for (var i = 0; i < this.glen; i++) {
				var next = ~~this.trieNodes[node][i];
				var old = next ^ (next >> 31);
				this.trieNodes[node][i] = nodeMap[old] ^ (next >> 31);
			}
		}
		for (var i = 1; i < this.trieNodes.length; i++) {
			this.trieNodes[nodeMap[i]] = this.trieNodes[i];
		}
		while (this.trieNodes.length > idx) {
			this.trieNodes.pop();
		}
		console.log(diff, nodeMap, idx);
	}
	*/

	function SubgroupSolver(genG, genH, genM) {
		//assert <genH>  <=  <genM>  <=  <genG>
		this.genG = genG;
		this.genH = genH;
		this.genM = genM;
		if (!genH) {
			var e = [];
			for (var i = 0; i < genG[0].length; i++) {
				e[i] = i;
			}
			this.genH = [e];
		}
	}

	SubgroupSolver.prototype.permHash = function(perm) {
		return String.fromCharCode.apply(null, perm);
	}

	SubgroupSolver.prototype.midCosetHash = function(perm) {
		return this.sgsM == null ? this.sgsG.isMember(permInv(perm), this.sgsMdepth) : this.permHash(this.sgsM.minElem(perm));
	}

	SubgroupSolver.prototype.initTables = function(maxCosetSize) {
		if (this.coset2idx) {
			return;
		}
		maxCosetSize = maxCosetSize || 100000;

		this.sgsH = new SchreierSims(this.genH);
		this.sgsG = new SchreierSims(this.sgsH);
		this.sgsG.extend(this.genG);
		var cosetSize = this.sgsG.size() / this.sgsH.size();
		this.isCosetSearch = this.sgsH.size() > 1;

		var midCosetSize = 1;
		if (this.genM) {
			this.sgsM = new SchreierSims(this.genM);
			midCosetSize = this.sgsG.size() / this.sgsM.size();
		} else if (this.sgsH.size() == 1) {
			this.sgsM = null;
			this.sgsMdepth = 0;
			for (var i = this.sgsG.e.length - 1; i >= 0; i--) {
				if (midCosetSize * this.sgsG.i2t[i].length > maxCosetSize) {
					break;
				}
				this.sgsMdepth = i;
				midCosetSize *= this.sgsG.i2t[i].length;
			}
		} else if (cosetSize <= maxCosetSize) { // subgroup <H>
			this.sgsM = new SchreierSims(this.genH);
			midCosetSize = cosetSize;
		} else { // trivial subgroup <G>
			this.sgsM = null;
			this.sgsMdepth = this.sgsG.e.length;
		}
		this.clen = midCosetSize;
		DEBUG && console.log('[Subgroup Solver] coset space:', cosetSize, 'mid coset size:', midCosetSize);

		this.genEx = [];
		this.genExi = [];
		this.genExMap = [];
		var genExSet = new Map();
		genExSet.set(this.permHash(this.sgsG.e), -1);
		for (var i = 0; i < this.genG.length; i++) {
			var perm = this.genG[i];
			var pow = 1;
			while (true) {
				var key = this.permHash(perm);
				if (genExSet.has(key)) {
					break;
				}
				genExSet.set(key, this.genEx.length);
				this.genEx.push(perm);
				this.genExi.push(permInv(perm));
				this.genExMap.push([i, pow]);
				perm = permMult(this.genG[i], perm);
				pow++;
			}
		}
		this.glen = this.genEx.length;
		for (var i = 0; i < this.glen; i++) {
			var genInv = permInv(this.genEx[i]);
			this.genExMap[i][2] = genExSet.get(this.permHash(genInv));
		}

		this.canon = new CanonSeqGen(this.genEx);
		this.canon.initTrie(2);
		this.canoni = new CanonSeqGen(this.genEx);
		for (var i = 0; i < this.canon.skipSeqs.length; i++) {
			var seq = this.canon.skipSeqs[i].slice();
			seq.reverse();
			for (var j = 0; j < seq.length; j++) {
				seq[j] = this.genExMap[seq[j]][2];
			}
			this.canoni.addSkipSeq(seq);
		}
		this.canoni.refillNext();

		// move table, {coset <=> representative} for G/M
		this.moveTable = [];
		this.idx2coset = [this.sgsG.e];
		this.coset2idx = {};
		this.coset2idx[this.midCosetHash(this.sgsG.e)] = 0;
		var sumPrun = 0;
		for (var i = 0; i < this.idx2coset.length; i++) {
			if (i >= midCosetSize) {
				console.log('ERROR!');
				break;
			}
			var perm = this.idx2coset[i];
			for (var j = 0; j < this.glen; j++) {
				if (this.genExMap[j][1] != 1) {
					continue;
				}
				var newp = permMult(this.genEx[j], perm);
				var key = this.midCosetHash(newp);
				if (!(key in this.coset2idx)) {
					this.coset2idx[key] = this.idx2coset.length;
					this.idx2coset.push(newp);
				}
				this.moveTable[i * this.glen + j] = this.coset2idx[key];
			}
		}
		var stdMove = null;
		for (var j = 0; j < this.glen; j++) {
			if (this.genExMap[j][1] == 1) {
				stdMove = j;
				continue;
			}
			for (var i = 0; i < this.clen; i++) {
				this.moveTable[i * this.glen + j] = this.moveTable[this.moveTable[i * this.glen + j - 1] * this.glen + stdMove];
			}
		}
		this.prunTable = this.initPrunTable(this.sgsG.e);
		DEBUG && console.log('[Subgroup Solver] prun table size:', this.prunTable[0].length);
	}

	SubgroupSolver.prototype.idaMidSearch = function(pidx, maxl, lm, trieNodes, moves, curPerm, insertPerm, prunTable, callback) {
		var nodePrun = prunTable[0][pidx];
		if (nodePrun > maxl) {
			return false;
		}
		if (maxl == 0) {
			if (pidx >= this.clen) {
				moves.push(-1);
				var newPerm = permMult(curPerm, insertPerm);
				var ret = callback(moves, newPerm);
				moves.pop();
				return ret;
			}
			return callback(moves, curPerm);
		}

		if (pidx >= this.clen && lm != 0) {
			var newpidx = prunTable[3][pidx - this.clen];
			moves.push(-1);
			var newPerm = permMult(curPerm, insertPerm);
			var ret = this.idaMidSearch(newpidx, maxl, 1, trieNodes, moves, newPerm, insertPerm, prunTable, callback);
			moves.pop();
			if (ret) {
				return ret;
			}
		}

		var node = trieNodes[lm || 1];
		var glenBase = pidx * ((this.glen + 31) >> 5);

		for (var mbase = 0; mbase < this.glen; mbase += 32) {
			var mask = node[this.glen + (mbase >> 5)];
			mask |= (nodePrun >= maxl - 1) ? prunTable[nodePrun - maxl + 2][glenBase + (mbase >> 5)] : 0;
			mask = ~mask & (this.glen - mbase >= 32 ? -1 : ((1 << this.glen - mbase) - 1));
			while (mask != 0) {
				var midx = 31 - Math.clz32(mask);
				mask -= 1 << midx;
				midx += mbase;

				var cidx = pidx % this.clen;
				var newpidx = this.moveTable[cidx * this.glen + midx] + pidx - cidx;
				if (DEBUG && prunTable[0][newpidx] >= maxl) {
					debugger;
				}
				var nextCanon = node[midx];
				moves.push(midx);
				var newPerm = permMult(curPerm, this.genExi[midx]);
				var ret = this.idaMidSearch(newpidx, maxl - 1, nextCanon ^ (nextCanon >> 31), trieNodes, moves, newPerm, insertPerm, prunTable, callback);
				moves.pop();
				if (ret) {
					return ret;
				}
			}
		}
		return false;
	}

	SubgroupSolver.prototype.initPrunTable = function(perm, tryNISS) {
		var pidx = this.coset2idx[this.midCosetHash(perm)];
		var prunTable = [];
		var fartherMask = [];
		var nocloserMask = [];
		var maskBase = (this.glen + 31) >> 5;
		for (var i = 0; i < this.clen; i++) {
			prunTable[i] = -1;
		}
		var permMove = [];
		if (tryNISS) {
			for (var i = 0; i < this.clen; i++) {
				prunTable.push(-1, -1);
				permMove[i] = this.coset2idx[this.midCosetHash(permMult(perm, this.idx2coset[i]))];
				permMove[permMove[i] + this.clen] = i;
			}
			prunTable[0] = 0;
		} else {
			prunTable[pidx] = 0;
		}
		var fill = 1;
		var lastfill = 0;
		var curDepth = 0;
		while (fill != lastfill) {
			lastfill = fill;
			for (var idx = 0; idx < prunTable.length; idx++) {
				if (prunTable[idx] != curDepth) {
					continue;
				}
				var cidx = idx % this.clen;
				var midx = idx - cidx; // 0 - normal, 1 - after perm inserted, 2 - after permi inserted
				for (var m = 0; m < this.glen; m++) {
					var newIdx = this.moveTable[cidx * this.glen + m] + midx;
					var newPrun = prunTable[newIdx];
					if (prunTable[newIdx] == -1) {
						prunTable[newIdx] = curDepth + 1;
						newPrun = curDepth + 1;
						fill++;
					}
					if (newPrun > curDepth) {
						fartherMask[idx * maskBase + (m >> 5)] |= 1 << (m & 0x1f);
					}
					if (newPrun >= curDepth) {
						nocloserMask[idx * maskBase + (m >> 5)] |= 1 << (m & 0x1f);
					}
				}
				if (!tryNISS || midx != 0) {
					continue;
				}
				// insert perm/permi
				for (var m = 0; m < 2; m++) {
					var newIdx = permMove[cidx + (1 - m) * this.clen] + (m + 1) * this.clen;
					if (prunTable[newIdx] == -1) {
						prunTable[newIdx] = curDepth;
						fill++;
					}
				}
			}
			curDepth++;
		}
		return [prunTable, fartherMask, nocloserMask, permMove, curDepth];
	}

	// 0 - normal, 1 - solved, 2 - unsolvable
	SubgroupSolver.prototype.checkPerm = function(perm) {
		this.initTables();
		if (this.sgsH.isMember(perm) >= 0) {
			return 1;
		} else if (this.sgsG.isMember(perm) < 0) {
			return 2;
		} else {
			return 0;
		}
	}

	SubgroupSolver.ONLY_IDA = 0x1;
	SubgroupSolver.ALLOW_PRE = 0x2;

	SubgroupSolver.prototype.DissectionSolve = function(perm, minl, maxl, permCtx, solCallback) {
		permCtx = permCtx || {};
		var tt = $.now();
		this.initTables();
		DEBUG && console.log('[Subgroup Solver] finished init tables, tt=', $.now() - tt);
		if (this.sgsG.isMember(perm) < 0) {
			console.log('[Subgroup Solver] NOT A MEMBER OF G');
			return;
		}
		var pidx = this.coset2idx[this.midCosetHash(perm)];
		if (!pidx && pidx !== 0) {
			console.log('[Subgroup Solver] ERROR!');
			return;
		}
		var onlyIDA = (permCtx.mask & SubgroupSolver.ONLY_IDA) != 0;
		var tryNISS = (permCtx.mask & SubgroupSolver.ALLOW_PRE) != 0 && this.isCosetSearch;
		var ret = null;
		var prunTable1 = this.prunTable;
		var prunTable2 = null;
		if (tryNISS) {
			permCtx.prunTable = permCtx.prunTable || this.initPrunTable(perm, tryNISS);
			prunTable2 = permCtx.prunTable;
			prunTable1 = prunTable2;
			pidx = this.clen;
		}
		DEBUG && console.log('[Subgroup Solver] finish init searching, prun value:', prunTable1[0][pidx], 'tt=', $.now() - tt);
		for (var depth = Math.max(minl, prunTable1[0][pidx]); depth <= maxl; depth++) {
			var s1tot = 0;
			var s2tot = 0;
			var permi = permInv(perm);
			if (onlyIDA || depth <= this.prunTable[4]) {
				ret = this.idaMidSearch(tryNISS ? this.clen : pidx, depth,
						1, this.canon.trieNodes, [],
						this.sgsG.toKeyIdx(tryNISS ? null : permi), permi, prunTable1,
						(moves, permKey) => {
					s1tot++;
					if (this.sgsG.isSubgroupMemberByKey(permKey, this.sgsH) < 0) {
						return;
					}
					var solution = [];
					for (var i = 0; i < moves.length; i++) {
						solution.push(moves[i] == -1 ? -1 : this.genExMap[moves[i]].slice(0, 2));
					}
					return solCallback ? solCallback(solution) : solution;
				});
				DEBUG && console.log('[Subgroup Solver] ida ', s1tot + s2tot, 'node(s) checked at', depth, 'tt=', $.now() - tt);
				if (ret) {
					return ret;
				}
				continue;
			}
			var mid = ~~(depth / 2);
			if (!prunTable2) {
				prunTable2 = this.initPrunTable(perm, tryNISS);
			}
			var preSize = tryNISS ? 2 : 1;
			var mpcnt = 0;
			var mpsizes = [];
			for (var mpidx = 0; mpidx < this.clen * preSize; mpidx++) {
				//pidx at mid == mpidx
				var mpidx1 = mpidx;
				var mpidx2 = mpidx + (tryNISS ? (mpidx >= this.clen ? -this.clen : this.clen * 2) : 0);
				if (prunTable1[0][mpidx1] > mid || prunTable2[0][mpidx2] > depth - mid) {
					continue;
				}
				mpcnt++;

				// search from mpidx to 0
				var visited = new Map();
				var size1 = 0;
				var size2 = 0;
				var perm0 = this.isCosetSearch ? this.sgsG.e : this.sgsG.toKeyIdx();
				this.idaMidSearch(mpidx1, mid,
						0, this.canon.trieNodes, [],
						perm0, permi, prunTable1,
						(moves, permKey) => {
					var key;
					if (this.isCosetSearch) {
						var permRep = this.sgsH.minElem(permKey);
						key = this.permHash(permRep);
					} else {
						key = this.permHash(permKey);
					}
					size1++;
					var sols1h = visited.get(key) || [];
					sols1h.push(moves.slice());
					visited.set(key, sols1h);
				});

				//search from mpidx to pidx
				ret = this.idaMidSearch(mpidx2, depth - mid,
						1, this.canoni.trieNodes, [],
						perm0, perm, prunTable2,
						(moves, permKey) => {
					// mp * move2 = perm, mp * move1 = I  =>  perm * move2' * move1 = I  =>  move1 = move2 * perm'
					var finalPermKey = tryNISS ? permKey : permMult(permKey, perm);
					var key;
					if (this.isCosetSearch) {
						var permRep = this.sgsH.minElem(finalPermKey);
						key = this.permHash(permRep);
					} else {
						key = this.permHash(finalPermKey);
					}

					size2++;
					if (visited.has(key)) {
						var sols2h = [];
						var node = 1;
						for (var i = 0; i < moves.length; i++) {
							var move = moves[moves.length - 1 - i];
							move = move == -1 ? -1 : this.genExMap[move][2];
							node = move == -1 ? 1 : this.canon.trieNodes[node][move];
							if (DEBUG && node == -1) {
								debugger;
							}
							node ^= node >> 31;
							sols2h.push(move == -1 ? -1 : this.genExMap[move].slice(0, 2));
						}
						var sols1h = visited.get(key);
						for (var i = 0; i < sols1h.length; i++) {
							var solution = sols2h.slice();
							var node2 = node;
							for (var j = 0; j < sols1h[i].length; j++) {
								var move = sols1h[i][j];
								node2 = move == -1 ? 1 : this.canon.trieNodes[node2][move];
								if (node2 == -1) {
									break;
								}
								node2 ^= node2 >> 31;
								solution.push(move == -1 ? -1 : this.genExMap[move].slice(0, 2));
							}
							if (node2 == -1) {
								continue;
							}
							var chk = solCallback ? solCallback(solution) : solution;
							if (chk) {
								return chk;
							}
						}
					}
				});
				mpsizes.push([mpidx, size1, size2]);
				s1tot += size1;
				s2tot += size2;
				if (ret) {
					break;
				}
			}
			DEBUG && console.log('[Subgroup Solver] dis ', s1tot + s2tot, 'node(s) checked at', depth, 'tt=', $.now() - tt);
			if (ret) {
				break;
			}
		}
		return ret;
	}

	SubgroupSolver.prototype.godsAlgo = function(depth) {
		this.initTables();
		var stateCnt = 0;
		for (var i = 0; i < this.clen; i++) {
			var perm = this.idx2coset[i];
			var visited = new Set();
			for (var maxl = 0; maxl <= depth; maxl++) {
				var perm0 = this.isCosetSearch ? this.sgsG.e : this.sgsG.toKeyIdx();
				this.idaMidSearch(i, maxl,
						1, this.canon.trieNodes, [],
						perm0, null, this.prunTable,
						(moves, permKey) => {
					var key;
					if (this.isCosetSearch) {
						var permRep = this.sgsH.minElem(permKey);
						key = this.permHash(permRep);
					} else {
						key = this.permHash(permKey);
					}
					if (!visited.has(key)) {
						stateCnt++;
						visited.add(key);
					}
				});
			}
		}
		return stateCnt;
	}

	return {
		permMult: permMult,
		permInv: permInv,
		permCmp: permCmp,
		CanonSeqGen: CanonSeqGen,
		SchreierSims: SchreierSims,
		SubgroupSolver: SubgroupSolver
	}
})(mathlib.rn);

;
var poly3d = (function() {
	var EPS = 1e-6;

	function Point(x, y, z) {
		this.x = x;
		this.y = y;
		this.z = z;
	}

	var _ = Point.prototype;

	_.abs = function(p) {
		return p ? Math.hypot(this.x - p.x, this.y - p.y, this.z - p.z) : Math.hypot(this.x, this.y, this.z);
	}

	_.add = function(p, scalar) {
		if (scalar === undefined) {
			scalar = 1;
		}
		return new Point(this.x + p.x * scalar, this.y + p.y * scalar, this.z + p.z * scalar);
	}

	_.scalar = function(w) {
		return new Point(this.x * w, this.y * w, this.z * w);
	}

	_.normalized = function() {
		var abs = Math.hypot(this.x, this.y, this.z);
		return abs < EPS ? new Point(1, 0, 0) : new Point(this.x / abs, this.y / abs, this.z / abs);
	}

	_.inprod = function(p) {
		return this.x * p.x + this.y * p.y + this.z * p.z;
	}

	_.outprod = function(p) {
		return new Point(
			this.y * p.z - this.z * p.y,
			this.z * p.x - this.x * p.z,
			this.x * p.y - this.y * p.x
		);
	}

	_.triangleArea = function(p1, p2) {
		var v10x = p1.x - this.x;
		var v10y = p1.y - this.y;
		var v10z = p1.z - this.z;
		var v20x = p2.x - this.x;
		var v20y = p2.y - this.y;
		var v20z = p2.z - this.z;
		return Math.hypot(
			v10y * v20z - v10z * v20y,
			v10z * v20x - v10x * v20z,
			v10x * v20y - v10y * v20x
		) / 2;
	}

	function RotTrans(norm, theta) {
		var c = Math.cos(theta),
			s = Math.sin(theta),
			t = 1 - c,
			x = norm.x,
			y = norm.y,
			z = norm.z,
			tx = t * x,
			ty = t * y;
		this.mat = [
			tx * x + c, tx * y - s * z, tx * z + s * y,
			tx * y + s * z, ty * y + c, ty * z - s * x,
			tx * z - s * y, ty * z + s * x, t * z * z + c
		];
	}

	_ = RotTrans.prototype;

	_.perform = function(p) {
		var mat = this.mat;
		return new Point(
			mat[0] * p.x + mat[1] * p.y + mat[2] * p.z,
			mat[3] * p.x + mat[4] * p.y + mat[5] * p.z,
			mat[6] * p.x + mat[7] * p.y + mat[8] * p.z
		);
	}

	// {(x, y, z) | x * norm.x + y * norm.y + z * norm.z = dis}
	function Plane(norm, dis) {
		this.norm = norm;
		this.dis = typeof(dis) == 'number' ? dis : 1;
	}

	Plane.prototype.side = function(point) {
		return this.norm.inprod(point) - this.dis;
	}

	function Sphere(ct, radius, norm) {
		this.ct = ct;
		this.radius = radius;
		if (norm) {
			this.norm = norm;
		}
	}

	Sphere.prototype.side = function(point) { // when radius > 0, >0: outside, <0: inside
		return (this.ct.abs(point) - Math.abs(this.radius)) * (this.radius > 0 ? 1 : -1);
	}

	function Segment(p1, p2) {
		this.p1 = p1;
		this.p2 = p2;
	}

	_ = Segment.prototype;

	_.getMid = function() {
		return this.p1.add(this.p2).scalar(0.5);;
	}

	_.genMids = function() {
		return [];
	}

	_.slice = function(p1, p2) {
		return new Segment(p1, p2);
	}

	_.revert = function() {
		return new Segment(this.p2, this.p1);
	}

	_.rankKey = function(p) {
		return this.p2.add(this.p1, -1).inprod(p);
	}

	_.intersect = function(obj) {
		var ret = [];
		if (obj instanceof Plane) {
			var prod1 = this.p1.inprod(obj.norm) - obj.dis;
			var prod2 = this.p2.inprod(obj.norm) - obj.dis;
			if (Math.abs(prod1 - prod2) < EPS) {
				return [];
			}
			var lambda = -prod1 / (prod2 - prod1);
			if (Math.abs(lambda) < EPS || Math.abs(lambda - 1) < EPS) {
				ret.push(Math.abs(lambda) < EPS ? this.p1 : this.p2);
			} else if (lambda > 0 && lambda < 1) {
				ret.push(this.p1.scalar(1 - lambda).add(this.p2, lambda));
			}
		} else if (obj instanceof Sphere) {
			// p = (1 - lambda) * p1 + lambda * p2, ||p - ct||^2 = radius^2
			// ||p1 - ct + lambda * (p2 - p1) ||^2 = radius^2
			// ||p2 - p1||^2 lambda^2 + 2 * <p2 - p1, p1 - ct> lambda + ||p1 - ct||^2 - radius^2 = 0
			var a = Math.pow(this.p1.abs(this.p2), 2);
			var b = this.p2.add(this.p1, -1).inprod(this.p1.add(obj.ct, -1)) * 2;
			var c = Math.pow(this.p1.abs(obj.ct), 2) - Math.pow(obj.radius, 2);
			var delta = b * b - 4 * a * c;
			if (delta <= 0) { // tangency or not intersected
				return [];
			}
			for (var sign = -1; sign < 2; sign += 2) {
				var lambda = (-b + sign * Math.sqrt(delta)) / (2 * a)
				if (Math.abs(lambda) < EPS || Math.abs(lambda - 1) < EPS) {
					ret.push(Math.abs(lambda) < EPS ? this.p1 : this.p2);
				} else if (lambda > 0 && lambda < 1) {
					ret.push(this.p1.scalar(1 - lambda).add(this.p2, lambda));
				}
			}
		}
		return ret;
	}

	function Arc(p1, p2, ct, norm) {
		this.p1 = p1;
		this.p2 = p2;
		this.ct = ct;
		this.norm = norm;
		this._fu = this.p1.add(this.ct, -1).normalized();
		this._fv = this.norm.outprod(this._fu);
		this._radius = this.ct.abs(p1);
		var ctp2 = this.p2.add(this.ct, -1);
		this._ang = (Math.atan2(this._fv.inprod(ctp2), this._fu.inprod(ctp2)) + Math.PI * 2 + EPS) % (Math.PI * 2) - EPS;
	}

	_ = Arc.prototype;

	_.getMid = function() {
		return this.ct.add(this._fu, Math.cos(this._ang / 2) * this._radius).add(this._fv, Math.sin(this._ang / 2) * this._radius);
	}

	_.genMids = function() {
		var nSegs = Math.ceil(this._ang / Math.PI * 180 / 10);
		var mids = [];
		for (var i = 0; i < nSegs - 1; i++) {
			var theta = this._ang / nSegs * (i + 1);
			mids.push(this.ct.add(this._fu, Math.cos(theta) * this._radius).add(this._fv, Math.sin(theta) * this._radius));
		}
		return mids;
	}

	_.slice = function(p1, p2) {
		return new Arc(p1, p2, this.ct, this.norm);
	}

	_.revert = function() {
		return new Arc(this.p2, this.p1, this.ct, this.norm.scalar(-1));
	}

	_.rankKey = function(p) {
		var vec1 = p.add(this.ct, -1);
		return Math.atan2(this._fv.inprod(vec1), this._fu.inprod(vec1));
	}

	_.intersect = function(obj) {
		var a, b, c;
		// p = ct + radius * (fu * cos(t) + fv * sin(t)), 0 <= t <= atan2(<p2 - ct , fv>, <p2 - ct, fu>);
		if (obj instanceof Plane) {
			// <p, norm> = dis => radius * <fu, norm> * cos(t) + radius * <fv, norm> * sin(t) = dis - <ct, norm>
			// t = +- acos(a / c) - phi
			a = this._radius * obj.norm.inprod(this._fv);
			b = this._radius * obj.norm.inprod(this._fu);
			c = obj.dis - obj.norm.inprod(this.ct);
		} else if (obj instanceof Sphere) {
			// ||p - ct2|| = radius2 => ||ct - ct2 + radius * (fu * cos(t) + fv * sin(t))|| = radius2
			// => ||ct - ct2||^2 + radius ^ 2 + 2 * <ct - ct2, radius * (fu * cos(t) + fv * sin(t))> = radius2^2
			// => <ct - ct2, radius * (fu * cos(t) + fv * sin(t))> = (radius2 ^ 2 - radius ^ 2 - ||ct - ct2||^2) / 2;
			var vec1 = this.ct.add(obj.ct, -1);
			a = this._radius * vec1.inprod(this._fv);
			b = this._radius * vec1.inprod(this._fu);
			c = ((obj.radius + this._radius) * (obj.radius - this._radius) - Math.pow(this.ct.abs(obj.ct), 2)) / 2;
		}
		// console.log(a, b, c, this, obj);
		//solve: b cos(t) + a sin(t) = c => sqrt(a*a+b*b) cos(t + phi) = c, phi = atan2(-a, b)
		var phi = Math.atan2(-a, b);
		var cos_t = c / Math.hypot(a, b);
		if (Math.abs(cos_t) >= 1) { // tangency or not intersected
			return [];
		}
		var ret = [];
		var t0 = Math.acos(cos_t);
		for (var sign = -1; sign < 2; sign += 2) {
			var t = (sign * t0 - phi + Math.PI * 4 + EPS) % (Math.PI * 2) - EPS;
			if (t > -EPS && t < this._ang + EPS) {
				ret.push(t);
			}
		}
		ret.sort(function(a, b) { return a - b; });
		for (var i = 0; i < ret.length; i++) {
			if (Math.abs(ret[i]) < EPS || Math.abs(ret[i] - this._ang) < EPS) {
				ret[i] = Math.abs(ret[i]) < EPS ? this.p1 : this.p2;
			} else {
				ret[i] = this.ct.add(this._fu, Math.cos(ret[i]) * this._radius).add(this._fv, Math.sin(ret[i]) * this._radius);
			}
		}
		for (var i = 0; i < ret.length; i++) {
			if (Math.abs(obj.side(ret[i])) > EPS) {
				debugger;
			}
			if (Math.abs(this.ct.abs(ret[i]) - this._radius) > EPS) {
				debugger;
			}
			if (Math.abs(this.norm.inprod(this.ct) - this.norm.inprod(ret[i])) > EPS) {
				debugger;
			}
		}
		// console.log(ret, this._radius);
		return ret;
	}

	// assert points.length >= 3, assume paths[i].p2 = paths[i + ].p1
	function Polygon(paths) {
		this.paths = paths.slice();
		var norm;
		for (var i = 0; i < paths.length; i++) {
			if (paths[i].ct) {
				norm = paths[i].norm;
				break;
			}
			var candNorm = paths[0].p2.add(paths[0].p1, -1).outprod(paths[1].p2.add(paths[1].p1, -1));
			if (candNorm.abs() > EPS * 10) {
				norm = candNorm.normalized();
				break;
			}
		}
		this.area = 0;
		if (!norm) {
			return;
		}
		var center = new Point(0, 0, 0);
		for (var i = 1; i < paths.length - 1; i++) {
			var area = paths[i].p1.add(paths[0].p1, -1).outprod(paths[i].p2.add(paths[i].p1, -1)).inprod(norm) / 2;
			center = center.add(paths[0].p1, area / 3);
			center = center.add(paths[i].p1, area / 3);
			center = center.add(paths[i].p2, area / 3);
			this.area += area;
		}
		for (var i = 0; i < paths.length; i++) {
			if (!paths[i].ct) {
				continue;
			}
			var arc = paths[i];
			var theta = arc._ang / 2;
			var h = 4 * arc._radius * Math.pow(Math.sin(arc._ang / 2), 3) / 3 / (arc._ang - Math.sin(arc._ang));
			area = Math.pow(arc._radius, 2) * (arc._ang - Math.sin(arc._ang)) / 2 * arc.norm.inprod(norm);
			var centroid = arc.ct.add(arc.norm.outprod(arc.p2.add(arc.p1, -1)).normalized(), -h);
			center = center.add(centroid, area);
			this.area += area;
		}
		this.center = center.scalar(1 / this.area);
		this.norm = this.area > 0 ? norm : norm.scalar(-1);
		this.area = Math.abs(this.area);
		this.dis = this.norm.inprod(paths[0].p1);
	}

	_ = Polygon.prototype;

	Polygon.fromVertices = function(vertices) {
		var paths = [];
		for (var i = 0; i < vertices.length; i++) {
			paths.push(new Segment(vertices[i], vertices[(i + 1) % vertices.length]));
		}
		return new Polygon(paths);
	}

	_.projection = function(norms) {
		var ret = [];
		for (var i = 0; i < this.paths.length; i++) {
			var points = [this.paths[i].p1].concat(this.paths[i].genMids());
			for (var k = 0; k < points.length; k++) {
				var coord = [];
				for (var j = 0; j < norms.length; j++) {
					coord.push(points[k].inprod(norms[j]));
				}
				ret.push(coord);
			}
		}
		return ret;
	}

	_.split = function(obj) {
		// calculate all intersects
		var paths = [[], []];
		var nCuts = 0;
		var refSide = obj.side(this.center) < 0 ? 1 : 0; // 0 outside, 1 inside
		for (var i = 0; i < this.paths.length; i++) {
			var path = this.paths[i];
			var points = path.intersect(obj);
			nCuts += points.length;
			var start = path.p1;
			for (var j = 0; j < points.length; j++) {
				if (start.abs(points[j]) > EPS) {
					var newPath = path.slice(start, points[j]);
					paths[obj.side(newPath.getMid()) < 0 ? 1 : 0].push(newPath);
					start = points[j];
				}
			}
			if (start.abs(path.p2) > EPS) {
				var remainPath = start == path.p1 ? path : path.slice(start, path.p2);
				var sideFloat = obj.side(remainPath.getMid());
				paths[Math.abs(sideFloat) < EPS ? refSide : sideFloat < 0 ? 1 : 0].push(remainPath);
			}
		}

		var cutBound;
		if (obj instanceof Plane) {
			if (nCuts == 0) {
				return paths[0].length == 0 ? [[], [this]] : [[this], []];
			}
			cutBound = new Segment(new Point(0, 0, 0), obj.norm.outprod(this.norm));
		} else if (obj instanceof Sphere) {
			var ct = obj.ct.add(this.norm, -this.norm.inprod(obj.ct) + this.dis);
			var radius = Math.pow(obj.radius, 2) - Math.pow(this.dis - this.norm.inprod(obj.ct), 2);
			if (radius <= 0) {
				return paths[0].length == 0 ? [[], [this]] : [[this], []];
			}
			radius = Math.sqrt(radius);
			var p1 = this.paths[1].p1.add(this.paths[0].p1, -1).normalized().scalar(radius).add(ct);
			cutBound = new Arc(p1, p1, ct, this.norm.scalar(obj.radius > 0 ? -1 : 1));
		}

		var polys = [[], []];
		// DEBUG && console.log('cut bound=', JSON.stringify(cutBound));

		for (var side = 0; side < 2; side++) {
			// mark all near-bound points
			var sign = side * 2 - 1;
			var pathStart = [];
			var pathsSide = paths[side];
			for (var i = 0, len = pathsSide.length; i < len; i++) {
				var nextIdx = (i + 1) % len;
				if (pathsSide[i].p2.abs(pathsSide[nextIdx].p1) > EPS) {
					pathStart.push([nextIdx, cutBound.rankKey(pathsSide[nextIdx].p1), pathsSide[nextIdx].p1]);
				}
			}
			pathStart.sort((a, b) => a[1] - b[1]);
			// DEBUG && console.log('sort result', JSON.stringify(pathStart));
			var usedCnt = 0;
			var used = [];
			// DEBUG && console.log('handle side', side, 'pathsSide.length=', pathsSide.length, JSON.stringify(pathsSide));
			while (usedCnt < pathsSide.length) {
				var curPaths = [];
				var idx = 0;
				while (used[idx]) {
					idx++;
				}
				// DEBUG && console.log('handle side', side, 'start idx=', idx);
				while (true) {
					var path = pathsSide[idx];
					curPaths.push(path);
					used[idx] = 1;
					usedCnt++;
					// DEBUG && console.log('path add', JSON.stringify(path), 'used=', JSON.stringify(used), 'usedCnt=', usedCnt, curPaths.length);
					if (path.p2.abs(curPaths[0].p1) < EPS) { // close path
						break;
					}
					idx = (idx + 1) % len;
					if (path.p2.abs(pathsSide[idx].p1) < EPS) {
						continue;
					}
					var key = cutBound.rankKey(path.p2);
					var next = 0;
					for (var i = 0; i < pathStart.length; i++) {
						if (pathStart[i][1] > key) {
							next = i;
							break;
						}
					}
					idx = pathStart[next][0];
					pathStart.splice(next, 1);
					curPaths.push(cutBound.slice(path.p2, pathsSide[idx].p1));
					// DEBUG && console.log('path addcut', JSON.stringify(cutBound.slice(path.p2, pathsSide[idx].p1)), 'remain start=', pathStart, curPaths.length);
					if (pathsSide[idx].p1.abs(curPaths[0].p1) < EPS) { // close path
						break;
					}
				}
				// DEBUG && console.log('close path=', JSON.stringify(curPaths));
				var poly = new Polygon(curPaths);
				if (poly.area > EPS) {
					polys[side].push(poly);
				} else {
					console.log('invalid path length', curPaths, poly);
				}
			}
			cutBound = cutBound.revert();
		}
		return polys;
	}

	_.trim = function(gap) {
		var toCutPlanes = [];
		var _point = this.paths.at(-1).p1;
		var poly = this;
		for (var i = 0; i < this.paths.length; i++) { // check paths[i]
			var path = this.paths[i];
			if (path instanceof Arc) {
				var radius = (this.norm.inprod(path.norm) > 0 ? 1 : -1) * path._radius; 
				poly = poly.split(new Sphere(path.ct, radius - gap / 2))[1][0];
			} else {
				var norm = path.p2.add(path.p1, -1).outprod(this.norm).normalized();
				var dis = norm.inprod(path.p2);
				poly = poly.split(new Plane(norm, dis - gap / 2))[1][0];
			}
			if (!poly) {
				return null;
			}
		}
		return poly;
	}

	// facePlanes = [plane1, plane2, ..., planeN]
	function PolyhedronPuzzle(facePlanes, faceVs, faceNames) {
		this.facePlanes = facePlanes.slice();
		this.faceNames = faceNames.slice();
		this.faceUVs = [];
		for (var i = 0; i < facePlanes.length; i++) {
			var faceNorm = facePlanes[i].norm;
			var faceV = faceVs[i];
			faceV = faceV.add(faceNorm, -faceV.inprod(faceNorm)).normalized();
			var faceU = faceV.outprod(faceNorm);
			this.faceUVs[i] = [faceU, faceV];
		}
		this.makeFacePolygons();
	}

	_ = PolyhedronPuzzle.prototype;

	// twistyPlanes = [plane1, plane2, ..., planeN]
	// twistyDetails = [[name1, maxPow1, planeIdx1_1, planeIdx1_2, ...], [name2, maxPow2, planeIdx2_1, ...], ...]
	_.setTwisty = function(twistyPlanes, twistyDetails) {
		this.twistyPlanes = twistyPlanes.slice();
		this.twistyDetails = twistyDetails.slice();
		this._twistyCache = {};
		for (var i = 0; i < twistyDetails.length; i++) {
			if (this.twistyDetails[i].length == 2) {
				this.twistyDetails[i].push(i);
			}
		}
		this.cutFacePolygons();
		this.makeMoveTable();
	}

	_.getTwistyIdx = function(laxis) {
		if (laxis in this._twistyCache) {
			return this._twistyCache[laxis];
		}
		var m = /^(\d*)([A-Z][A-Za-z]*)$/.exec(laxis);
		if (!m) {
			return -1;
		}
		var layerRe = new RegExp(m[1] + "(?=[A-Z])");
		var axis = m[2].split(/(?=[A-Z])/g);
		var faceSet = {};
		var faceCnt = 0;
		for (var i = 0; i < axis.length; i++) {
			if (faceSet[axis[i]] == undefined) {
				faceSet[axis[i]] = new RegExp(axis[i] + "(?=[A-Z]|$)");
				faceCnt++;
			}
		}
		var minRemain = [99, -1];
		var minIdx = -1;
		for (var i = 0; i < this.twistyDetails.length; i++) {
			var chkAxis = this.twistyDetails[i][0];
			if (!layerRe.exec(chkAxis)) {
				continue;
			}
			var remain = chkAxis.length - m[1].length;
			for (var face in faceSet) {
				if (faceSet[face].exec(chkAxis)) {
					remain -= face.length;
				} else {
					remain = 99;
					break;
				}
			}
			if (remain < minRemain[0]) {
				minRemain = [remain, i];
			}
		}
		this._twistyCache[laxis] = faceCnt == 1 && minRemain[0] != 0 ? -1 : minRemain[1];
		return this._twistyCache[laxis];
	}

	_.makeFacePolygons = function() {
		this.facesPolys = [];
		for (var face = 0; face < this.facePlanes.length; face++) {
			var norm = this.facePlanes[face].norm;
			var dis = this.facePlanes[face].dis;
			var faceCenter = norm.scalar(dis);
			var faceUV = this.faceUVs[face];
			var poly = Polygon.fromVertices([
				faceCenter.add(faceUV[0], 100),
				faceCenter.add(faceUV[1], 100),
				faceCenter.add(faceUV[0], -100),
				faceCenter.add(faceUV[1], -100)
			]);
			for (var fother = 0; fother < this.facePlanes.length; fother++) {
				if (fother == face) {
					continue;
				}
				poly = poly.split(this.facePlanes[fother])[1][0];
				if (!poly) { // all area in the plane is cut out, input is incorrect
					debugger
					break;
				}
			}
			this.facesPolys[face] = [poly];
		}
	}

	_.cutFacePolygons = function() {
		var cuts = this.twistyPlanes.slice();
		cuts.sort(function(a, b) { return (a.ct ? 1 : 0) - (b.ct ? 1 : 0); });
		// TODO we are not able to handle holes, so cut plane first
		for (var i = 0; i < cuts.length; i++) {
			var plane = cuts[i];
			this.enumFacesPolys((face, p, poly) => {
				var polys = poly.split(plane);
				polys = Array.prototype.concat.apply([], polys);
				this.facesPolys[face][p] = polys[0];
				for (var j = 1; j < polys.length; j++) {
					this.facesPolys[face].push(polys[j]);
				}
			});
		}
	}

	_.enumFacesPolys = function(callback) {
		var idx = 0;
		for (var face = 0; face < this.facesPolys.length; face++) {
			var facePolys = this.facesPolys[face];
			var polyLen = facePolys.length;
			for (var p = 0; p < polyLen; p++) {
				if (callback(face, p, facePolys[p], idx)) {
					return;
				}
				idx++;
			}
		}
	}

	_.makeMoveTable = function() {
		this.moveTable = [];
		var proj1d = [];
		var projNorm = new Point(1, 2, 3).normalized();
		this.enumFacesPolys((face, p, poly, idx) => {
			proj1d[idx] = [idx, projNorm.inprod(poly.center), poly.center];
		});
		proj1d.sort(function(a, b) { return a[1] - b[1]; });
		for (var i = 0; i < this.twistyDetails.length; i++) {
			var curMove = [];
			var planes = [];
			for (var j = 2; j < this.twistyDetails[i].length; j++) {
				planes.push(this.twistyPlanes[this.twistyDetails[i][j]]);
			}
			var trans = new RotTrans(planes[0].norm, Math.PI * 2 / this.twistyDetails[i][1]);
			this.enumFacesPolys((face, p, poly, idx) => {
				for (var j = 0; j < planes.length; j++) {
					if (planes[j].side(poly.center) < 0) {
						curMove[idx] = -1; // not affect by this twisty
						return;
					}
				}
				var movedCenter = trans.perform(poly.center);
				var movedProj = projNorm.inprod(movedCenter);
				var left = 0, right = proj1d.length - 1;
				while (right > left) {
					var mid = (right + left) >> 1;
					var midval = proj1d[mid][1];
					if (midval < movedProj - EPS) {
						left = mid + 1;
					} else {
						right = mid;
					}
				}
				for (var j = left; j < proj1d.length; j++) {
					if (proj1d[j][1] > movedProj + EPS) {
						debugger; // no moves found
					}
					if (movedCenter.abs(proj1d[j][2]) < EPS) {
						curMove[idx] = proj1d[j][0];
						break;
					}
				}
			});
			this.moveTable.push(curMove);
		}
	}

	function makePuzzle(nface, faceCuts, edgeCuts, cornCuts, faceMoves, edgeMoves, cornMoves) {
		var faceNorms = [];
		var faceVs = [];
		var faceNames = [];
		var facePow = 3;
		var edgePow = 2;
		var cornPow = 3;
		if (nface == 4) { // tetrahedron
			faceNorms = [
				new Point(0, -1, 0),
				new Point(-Math.sqrt(6) / 3, 1 / 3, -Math.sqrt(2) / 3),
				new Point(Math.sqrt(6) / 3, 1 / 3, -Math.sqrt(2) / 3),
				new Point(0, 1 / 3, Math.sqrt(8) / 3)
			];
			faceVs = [3, 2, 1, new Point(0, 1, 0)];
			faceNames = ["D", "L", "R", "F"];
		} else if (nface == 6) { // cube
			faceNorms = [
				new Point(0, 1, 0),
				new Point(1, 0, 0),
				new Point(0, 0, 1)
			];
			faceVs = [5, 0, 0, 2, 0, 0];
			faceNames = ["U", "R", "F", "D", "L", "B"];
			facePow = 4;
		} else if (nface == 8) { // octahedron
			faceNorms = [
				new Point(0, 1, 0),
				new Point(Math.sqrt(6) / 3, 1 / 3, Math.sqrt(2) / 3),
				new Point(-Math.sqrt(6) / 3, 1 / 3, Math.sqrt(2) / 3),
				new Point(0, -1 / 3, Math.sqrt(8) / 3)
			];
			var UBEdge = faceNorms[0].add(faceNorms[3], -1);
			faceVs = [7, UBEdge, UBEdge, 0, 7, UBEdge, UBEdge, 0];
			faceNames = ["U", "R", "L", "F", "D", "Bl", "Br", "B"];
			cornPow = 4;
		} else if (nface == 12) { // dodecahedron
			faceNorms = [
				new Point(0, Math.sqrt(5), 0)
			];
			for (var i = 0; i < 5; i++) {
				faceNorms.push(new Point(2 * Math.sin(0.4 * i * Math.PI), 1, 2 * Math.cos(0.4 * i * Math.PI)));
			}
			faceVs = [7, 0, 3, 7, 7, 4, 7, 0, 3, 7, 7, 4];
			faceNames = ["U", "F", "R", "Br", "Bl", "L", "D", "B", "Dbl", "Dl", "Dr", "Dbr"];
			facePow = 5;
		} else if (nface == 20) { // icosahedron
			for (var i = 0; i < 5; i++) {
				var r1 = Math.sqrt(5) + 1;
				var r2 = Math.sqrt(5) + 3;
				faceNorms.push(new Point(r1 * Math.sin(0.4 * i * Math.PI), Math.sqrt(5) + 2, r1 * Math.cos(0.4 * i * Math.PI)));
				faceNorms.push(new Point(r2 * Math.sin(0.4 * i * Math.PI), 1, r2 * Math.cos(0.4 * i * Math.PI)));
				faceVs[i * 2] = i * 2 + 11;
				faceVs[i * 2 + 1] = i * 2
				faceVs[i * 2 + 10] = i * 2 + 11;
				faceVs[i * 2 + 11] = i * 2
			}
			faceNames = ["U", "F", "Ur", "R", "Ubr", "Br", "Ubl", "Bl", "Ul", "L", "D", "B", "Dl", "Lb", "Dfl", "Fl", "Dfr", "Fr", "Dr", "Rb"];
			cornPow = 5;
		} else { // invalid input
			debugger;
		}
		if (nface != 4) {
			for (var i = 0, length = faceNorms.length; i < length; i++) {
				faceNorms[i] = faceNorms[i].normalized();
				faceNorms.push(faceNorms[i].scalar(-1));
			}
		}

		var facePlanes = [];
		for (var i = 0; i < faceNorms.length; i++) {
			facePlanes.push(new Plane(faceNorms[i]));
			if (typeof(faceVs[i]) == 'number') {
				faceVs[i] = faceNorms[faceVs[i]];
			}
		}

		var puzzle = new PolyhedronPuzzle(facePlanes, faceVs, faceNames);

		var twistyPlanes = [];
		var twistyDetails = [];

		function addAxes(norms, names, pow, cuts, moves) {
			if (!cuts || cuts.length == 0) {
				return;
			}
			if (!moves) {
				moves = [];
				for (var i = 0; i < cuts.length; i++) {
					moves[i] = i;
				}
			}
			for (var i = 0; i < norms.length; i++) {
				var planeBase = twistyPlanes.length;
				for (var j = 0; j < cuts.length; j++) {
					if (typeof(cuts[j]) == 'number') { // plane
						twistyPlanes.push(new Plane(norms[i], cuts[j]));
					} else { // sphere
						twistyPlanes.push(new Sphere(norms[i].scalar(cuts[j][0]), cuts[j][1], norms[i]));
					}
				}
				for (var j = 0; j < moves.length; j++) {
					var detail = [j + "" + names[i], pow];
					var planes = typeof(moves[j]) == 'number' ? [moves[j]] : moves[j];
					for (var k = 0; k < planes.length; k++) {
						detail.push(planes[k] + planeBase);
					}
					twistyDetails.push(detail);
				}
			}
		}

		addAxes(faceNorms, faceNames, facePow, faceCuts, faceMoves);

		if (edgeCuts && edgeCuts.length > 0) {
			var edgeNorms = [];
			var edgeNames = [];
			puzzle.enumFacesPolys(function(face, p, poly) {
				var _point = poly.paths.at(-1).p1;
				for (var i = 0; i < poly.paths.length; i++) {
					var point = poly.paths[i].p1;
					var edgeNorm = point.add(_point).normalized();
					for (var j = 0; j < edgeNorms.length; j++) {
						if (edgeNorm.abs(edgeNorms[j]) < EPS) {
							edgeNames[j] += faceNames[face];
							edgeNorm = null;
							break;
						}
					}
					if (edgeNorm) {
						edgeNorms.push(edgeNorm);
						edgeNames.push(faceNames[face]);
					}
					_point = point;
				}
			});
			addAxes(edgeNorms, edgeNames, edgePow, edgeCuts, edgeMoves);
		}
		if (cornCuts && cornCuts.length > 0) {
			var cornNorms = [];
			var cornNames = [];
			puzzle.enumFacesPolys(function(face, p, poly) {
				for (var i = 0; i < poly.paths.length; i++) {
					var cornNorm  = poly.paths[i].p1.normalized();
					for (var j = 0; j < cornNorms.length; j++) {
						if (cornNorm.abs(cornNorms[j]) < EPS) {
							cornNames[j] += faceNames[face];
							cornNorm = null;
							break;
						}
					}
					if (cornNorm) {
						cornNorms.push(cornNorm);
						cornNames.push(faceNames[face]);
					}
				}
			});
			addAxes(cornNorms, cornNames, cornPow, cornCuts, cornMoves);
		}

		puzzle.setTwisty(twistyPlanes, twistyDetails);

		DEBUG && console.log('[poly3dlib] create puzzle: ', puzzle);

		return puzzle;
	}

	// return [sizes, polys], polys = [ [xs, ys, face], ... ]
	function renderNet(puzzle, gap, minArea) {
		var faceTrans = [];
		var nface = puzzle.facePlanes.length;
		gap = gap || 0;
		var sizes = [0, 0];
		if (nface == 4) { // tetrahedron
			var hw = Math.sqrt(6) * (1 + gap);
			var hwdsq3 = hw / Math.sqrt(3);
			faceTrans = [
				[hw * 2, hwdsq3 * 4], [hw * 1, hwdsq3 * 1],
				[hw * 3, hwdsq3 * 1], [hw * 2, hwdsq3 * 2]
			];
			sizes = [hw * 4, hwdsq3 * 6];
		} else if (nface == 6) { // cube
			var hw = (1 + gap);
			faceTrans = [
				[hw * 3, hw], [hw * 5, hw * 3], [hw * 3, hw * 3],
				[hw * 3, hw * 5], [hw, hw * 3], [hw * 7, hw * 3]
			];
			sizes = [hw * 8, hw * 6];
		} else if (nface == 8) { // octahedron
			var hwdsq3 = Math.sqrt(6) * (1 + gap) / 2 / Math.sqrt(3);
			var sq3 = Math.sqrt(3);
			faceTrans = [
				[hwdsq3 * 3, hwdsq3 * 1, sq3, 1], [hwdsq3 * 5, hwdsq3 * 3, 1, sq3],
				[hwdsq3 * 1, hwdsq3 * 3, 1, sq3], [hwdsq3 * 3, hwdsq3 * 5, sq3, 1],
				[hwdsq3 * 9, hwdsq3 * 5, sq3, 1], [hwdsq3 * 11, hwdsq3 * 3, 1, sq3],
				[hwdsq3 * 7, hwdsq3 * 3, 1, sq3], [hwdsq3 * 9, hwdsq3 * 1, sq3, 1]
			];
			sizes = [hwdsq3 * 12, hwdsq3 * 6];
		} else if (nface == 12) { // dodecahedron
			var phi = (Math.sqrt(5) + 1) / 2;
			var hw = Math.sqrt(3 - phi) / Math.pow(phi, 2) * (1 + gap);
			var wec2 = hw * Math.tan(Math.PI * 0.3) * 2;
			var off1X = hw * (1 + 2 * phi);
			var off1Y = hw * (1 / Math.sin(Math.PI * 0.2) + Math.cos(Math.PI * 0.1) * 2);
			var off2X = hw * (4 + 5 * phi);
			var off2Y = wec2 + hw / Math.cos(Math.PI * 0.3);;
			faceTrans[0] = [off1X, off1Y];
			faceTrans[6] = [off2X, off2Y];
			for (var i = 0; i < 5; i++) {
				faceTrans[1 + i] = [off1X + Math.cos(Math.PI * (0.5 - 0.4 * i)) * wec2, off1Y + Math.sin(Math.PI * (0.5 - 0.4 * i)) * wec2];
				faceTrans[7 + i] = [off2X + Math.cos(Math.PI * (1.5 + 0.4 * i)) * wec2, off2Y + Math.sin(Math.PI * (1.5 + 0.4 * i)) * wec2];
			}
			sizes = [off1X + off2X, off1Y + off2Y];
		} else if (nface == 20) { // icosahedron
			var phi = (Math.sqrt(5) + 1) / 2;
			var hw = Math.sqrt(3) / Math.pow(phi, 2) * (1 + gap);
			for (var i = 0; i < 5; i++) {
				faceTrans[i * 2] = [((5 + i * 2) % 10 + 1) * hw, 2 * hw / Math.sqrt(3)];
				faceTrans[i * 2 + 1] = [((5 + i * 2) % 10 + 1) * hw, 4 * hw / Math.sqrt(3)];
				faceTrans[i * 2 + 10] = [(1 + i * 2) % 10 * hw, 7 * hw / Math.sqrt(3)];
				faceTrans[i * 2 + 11] = [(1 + i * 2) % 10 * hw, 5 * hw / Math.sqrt(3)];
			}
			sizes = [hw * 11, 9 * hw / Math.sqrt(3)];
		} else { // invalid input
			debugger;
		}
		var ret = [];
		var faceMeta = [];
		puzzle.enumFacesPolys(function(face, p, poly, idx) {
			if (poly.area < minArea) {
				return;
			}
			var cords = poly.projection(puzzle.faceUVs[face]);
			var trans = faceTrans[face];
			var arr = [[], []];
			for (var i = 0; i < cords.length; i++) {
				arr[0][i] = trans[0] + cords[i][0] * (trans[2] || 1);
				arr[1][i] = trans[1] - cords[i][1] * (trans[3] || 1);
			}
			arr[2] = face;
			ret[idx] = arr;
			faceMeta[face] = faceMeta[face] || [trans[0], trans[1], puzzle.faceNames[face]];
		});
		return [sizes, ret, faceMeta];
	}

	// parseFunc(m, p1, p2, ..) -> [layer, axis, pow] or null, toStrFunc(layer:int, axis:str, pow:int) -> moveString
	function makeParser(regexp, parseFunc, toStrFunc, preProcess) {
		return {
			parseScramble: function(regexp, parseFunc, preProcess, scramble) {
				if (!scramble || /^\s*$/.exec(scramble)) {
					return [];
				}
				if (preProcess) {
					scramble = preProcess(scramble);
				}
				var ret = [];
				scramble.replace(regexp, function() {
					var move = parseFunc.apply(null, arguments);
					if (move) {
						ret.push(["" + move[0] + move[1], move[2]]);
					}
				});
				return ret;
			}.bind(null, regexp, parseFunc, preProcess),
			move2str: function(toStrFunc, move) {
				var m = /^(\d+)([a-zA-Z]+)$/.exec(move[0]);
				if (!m) { // invalid move
					debugger;
					return "";
				}
				return toStrFunc(~~m[1], m[2], move[1]);
			}.bind(null, toStrFunc)
		}
	}

	function makePuzzleParser(puzzle) {
		return makeParser(/(?:^|\s*)(?:\[([a-zA-Z]+)(\d*)(')?\]|(\d*)([A-Z][a-zA-Z]*)(\d*)(')?)(?:$|\s*)/g, function(puzzle, m, p1, p2, p3, p4, p5, p6, p7) {
			var layer = p1 ? '0' : p4 == '' ? '1' : p4;
			var axis = p1 || p5;
			var pow = (p1 ? (p2 == '' ? 1 : ~~p2) : (p6 == '' ? 1 : ~~p6)) * ((p3 || p7) ? -1 : 1);
			var faces = axis.match(/[A-Z][a-z]*/g);
			if (puzzle.getTwistyIdx(layer + axis) != -1) {
				return [layer, axis, pow];
			}
		}.bind(null, puzzle), function(layer, axis, pow) {
			var move = axis + (Math.abs(pow) == 1 ? "" : Math.abs(pow)) + (pow < 0 ? "'" : "");
			return layer == 0 ? ('[' + move + ']') : move;
		});
	}

	function parsePolyParam(polyDef) {
		var paramCmd = polyDef.split(/\s+/g);
		var nFace = [4, 6, 8, 12, 20]['tcodi'.indexOf(paramCmd[0])];
		var polyParam = [nFace, [-5], [-5], [-5]];
		var cutIdx = 1;
		var m;
		for (var i = 1; i < paramCmd.length; i++) {
			if (/^[fev]$/.exec(paramCmd[i])) {
				cutIdx = ' fev'.indexOf(paramCmd[i]);
			} else if (/^[+-]?\d+(?:\.\d+)?$/.exec(paramCmd[i])) {
				polyParam[cutIdx].push(parseFloat(paramCmd[i]));
			} else if (/^\d+(?:\.\d+)?r[+-]?\d+(?:\.\d+)?$/.exec(paramCmd[i])) {
				var sphereCmd = paramCmd[i].split('r');
				polyParam[cutIdx].push([parseFloat(sphereCmd[0]), -parseFloat(sphereCmd[1])]);
			}
		}
		return polyParam;
	}

	function getFamousPuzzle(name, bindObj) {
		var polyParam, parser, scale = 1, pieceGap = 0.075, colors = [];
		if (/^(\d)\1\1$/.exec(name)) {
			var dim = /^(\d)\1\1$/.exec(name);
			dim = ~~dim[1];
			polyParam = [6, [-5]];
			for (var i = 0; i < (dim >> 1); i++) {
				polyParam[1].push(1 - (i + 1) * 2 / dim);
			}
		} else if (name == "pyr" || name == "mpyr") {
			polyParam = [4, [], [], {
				"pyr": [-5, 5/3, 1/3],
				"mpyr": [-5, 2, 1, 0]
			}[name]];
			scale = 0.51;
			pieceGap = 0.14;
			parser = makeParser(/(?:^|\s*)(?:([URLBurlb])(w?)(')?|\[([urlb])(')?\])(?:$|\s*)/g, function(m, p1, p2, p3, p4, p5) {
				var face = ["LRF", "DRF", "DLF", "DLR"]["URLB".indexOf((p1 || p4).toUpperCase())];
				return [p4 ? 0 : p2 ? 3 : p1 == p1.toUpperCase() ? 2 : 1, face, (p3 || p5) ? -1 : 1];
			}, function(layer, axis, pow) {
				var move = "urlb".charAt(["LRF", "DRF", "DLF", "DLR"].indexOf(axis));
				var powfix = pow < 0 ? "'" : "";
				return ["[" + move + powfix + "]", move + powfix, move.toUpperCase() + powfix, move.toUpperCase() + 'w' + powfix][layer];
			});
		} else if (name == "fto" || name == "dmd") {
			polyParam = {
				"fto": [8, [-5, 1/3, -1/3], [], [-5]],
				"dmd": [8, [-5, 0], [], [-5]]
			}[name];
			parser = makeParser(/(?:^|\s*)\[?([URFDLT]|(?:B[RL]?))(w)?(')?(\])?(?:$|\s*)/g, function(m, p1, p2, p3, p4) {
				return [p4 || p1 == 'T' ? 0 : p2 ? 2 : 1, p1 == 'T' ? 'URLF' : (p1[0] + p1.slice(1).toLowerCase()), p3 ? -1 : 1];
			}, function(layer, axis, pow) {
				var move = (axis.length > 3 ? 'T' : axis.toUpperCase()) + (layer == 2 ? 'w' : '') + (pow > 0 ? "" : "'");
				return layer == 0 ? ('[' + move + ']') : move;
			});
		} else if (name == "klm" || name == "mgm" || name == "prc" || name == "giga") {
			polyParam = [12, {
				"klm": [-5, 0.57, -0.57],
				"mgm": [-5, 0.72, -0.72],
				"giga": [-5, 0.83, -0.83, 0.66, -0.66],
				"prc": [-5, 0.4472136, -0.4472136]
			}[name]];
			scale = 1.18;
			pieceGap = 0.05;
			parser = makeParser(/(?:^|\s*)(?:([DLRdlr])(\+\+?|--?)|([UuFfy]|D?B?[RL]|d?b?[rl]|[DdBb])(\d?)('?)|\[([ufrl])(\d?)('?)\])(?:$|\s*)/g, function(m, p1, p2, p3, p4, p5, p6, p7, p8) {
				if (p1) {
					var fidx = "DLRdlr".indexOf(p1);
					return [fidx > 2 ? 4 : 2, ["D", "Dbl", "Dbr"][fidx % 3], (p2[0] == '-' ? -1 : 1) * p2.length];
				} else if (p3) {
					var pow = (p5 ? -1 : 1) * (~~p4 || 1);
					return p3[0] == 'y' ? [0, 'U', pow] :
						[p3[0] >= 'a' ? 3 : 1, p3[0].toUpperCase() + p3.slice(1).toLowerCase(), pow];
				} else {
					return [0, p6.toUpperCase(), (p8 ? -1 : 1) * (~~p7 || 1)];
				}
			}, function(layer, axis, pow) {
				pow = (pow + 7) % 5 - 2;
				var powfix = (Math.abs(pow) == 1 ? "" : Math.abs(pow)) + (pow >= 0 ? "" : "'");
				if (layer == 0) {
					return "[" + axis.toLowerCase() + powfix + "]";
				} else if (layer == 2 || layer == 4) {
					powfix = pow > 0 ? "+" : "-";
					axis = "DLR".charAt(["D", "Dbl", "Dbr"].indexOf(axis));
					return (layer == 4 ? axis.toLowerCase() : axis) + powfix + (Math.abs(pow) == 2 ? powfix : '');
				} else if (layer == 1) {
					return axis.toUpperCase() + powfix;
				} else if (layer == 3) {
					return axis.toLowerCase() + powfix;
				}
			}, function(scramble) {
				if (/^(\s*([+-]{2}\s*)+U'?\s*\n?)*$/.exec(scramble)) {
					scramble = tools.carrot2poch(scramble);
				}
				return scramble;
			});
		} else if (name == "heli" || name == "helicv" || name == "heli2x2") {
			polyParam = {
				"heli": [6, [-5], [-5, Math.sqrt(0.5)], [-5]],
				"helicv": [6, [-5], [-5, [2 * Math.sqrt(2), -Math.sqrt(5)]], [-5]],
				"heli2x2": [6, [-5, 0], [-5, [Math.sqrt(2), -0.6]], [-5, [Math.sqrt(3), -0.7]]]
			}[name];
			pieceGap = 0.05;
		} else if (/^crz3a$/.exec(name)) {
			polyParam = [6, [-5, 0.3333, [1, 0.75]], [], [], [0, [1, 2]]];
			parser = makeParser(/(?:^|\s*)([URFDLBxyz])(\d*)(')?(?:$|\s*)/g, function(m, p1, p2, p3) {
				var pow = (p2 == '' ? 1 : ~~p2) * (p3 ? -1 : 1);
				if ("xyz".indexOf(p1) != -1) {
					return [0, "RUF".charAt("xyz".indexOf(p1)), pow];
				}
				return [1, p1, pow];
			}, function(layer, axis, pow) {
				var powfix = (Math.abs(pow) == 1 ? "" : Math.abs(pow)) + (pow >= 0 ? "" : "'");
				return (layer == 0 ? "xyz".charAt("RUF".indexOf(axis)) : axis) + powfix;
			});
		} else if (/^(redi|dino)$/.exec(name)) {
			polyParam = name == 'redi' ? [6, [-5], [], [-5, 0.85]] : [6, [-5], [], [-5, Math.sqrt(1/3)]];
			var rediShort = 'FLBRflbrxyz';
			var rediLong = ['URF', 'UFL', 'ULB', 'URB', 'RFD', 'FDL', 'DLB', 'RDB', 'R', 'U', 'F'];
			parser = makeParser(/(?:^|\s*)([FLBRflbrxyz])(')?(?:$|\s*)/g, function(m, p1, p2, p3) {
				var midx = rediShort.indexOf(p1);
				return [midx >= 8 ? 0 : 1, rediLong[midx], p2 ? -1 : 1];
			}, function(layer, axis, pow) {
				return rediShort.charAt(rediLong.indexOf(axis)) + (pow >= 0 ? "" : "'");
			}, function(scramble) {
				if (/^(([LR]'? ){3,}x ){3,}/.exec(scramble)) {
					return scramble.replace(/L/g, 'B');
				}
				return scramble;
			});
		} else if (/^skb$/.exec(name)) {
			polyParam = [6, [-5], [], [-5, 0]];
			var skbShort = 'FlUrDLBRxyz';
			var skbLong = ['URF', 'UFL', 'ULB', 'URB', 'RFD', 'FDL', 'DLB', 'RDB', 'R', 'U', 'F'];
			parser = makeParser(/(?:^|\s*)([FlUrDLBRxyz])(')?(?:$|\s*)/g, function(m, p1, p2, p3) {
				var midx = skbShort.indexOf(p1);
				return [midx >= 8 ? 0 : 1, skbLong[midx], p2 ? -1 : 1];
			}, function(layer, axis, pow) {
				return skbShort.charAt(skbLong.indexOf(axis)) + (pow >= 0 ? "" : "'");
			});
		} else if (name == 'ctico') {
			polyParam = [20, [], [], [-5, 0]];
		} else {
			return null;
		}
		var nFace = polyParam[0];
		if (nFace == 4) {
			colors = $.col2std(kernel.getProp("colpyr"), [3, 1, 2, 0]);
		} else if (nFace == 6) {
			colors = $.col2std(kernel.getProp("colcube"), [3, 4, 5, 0, 1, 2]);
		} else if (nFace == 8) {
			colors = $.col2std(kernel.getProp("colfto"), [0, 3, 1, 2, 6, 7, 5, 4]);
		} else if (nFace == 12) {
			colors = $.col2std(kernel.getProp("colmgm"), [0, 2, 1, 5, 4, 3, 11, 9, 8, 7, 6, 10]);
		} else if (nFace == 20) {
			colors = $.col2std(kernel.getProp("colico"), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
		}

		bindObj = bindObj || {};
		bindObj.parser = parser;
		bindObj.polyParam = polyParam;
		bindObj.scale = (bindObj.scale || 1) * scale;
		bindObj.pieceGap = pieceGap;
		bindObj.colors = colors;
		return bindObj;
	}

	return {
		Point: Point,
		RotTrans: RotTrans,
		Plane: Plane,
		Sphere: Sphere,
		Segment: Segment,
		Arc: Arc,
		Polygon: Polygon,
		makePuzzle: makePuzzle,
		renderNet: renderNet,
		makeParser: makeParser,
		makePuzzleParser: makePuzzleParser,
		getFamousPuzzle: getFamousPuzzle,
		udpolyre: new RegExp("^(" + $.UDPOLY_RE + ")$"),
		parsePolyParam: parsePolyParam
	}
})();

;
var ftosolver = (function() {
	"use strict";
	//face-turning octahedron cube w/o identical pieces
	function FtoCubie(cp, co, ep, uf, rl) {
		this.cp = (cp && cp.slice()) || [0, 1, 2, 3, 4, 5];
		this.co = (co && co.slice()) || [0, 0, 0, 0, 0, 0];
		this.ep = (ep && ep.slice()) || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
		this.uf = (uf && uf.slice()) || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
		this.rl = (rl && rl.slice()) || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
	}

	var U = 0, F = 9, r = 18, l = 27, D = 36, B = 45, R = 54, L = 63;

	var cornFacelets = [
		[U + 0, R + 0, F + 0, L + 0],
		[U + 4, B + 8, r + 4, R + 8],
		[U + 8, L + 4, l + 8, B + 4],
		[l + 0, D + 0, r + 0, B + 0],
		[F + 4, D + 8, l + 4, L + 8],
		[r + 8, D + 4, F + 8, R + 4]
	];

	var edgeFacelets = [
		[U + 1, R + 3], [U + 3, L + 1], [U + 6, B + 6],
		[l + 1, D + 3], [r + 3, D + 1], [F + 6, D + 6],
		[F + 3, R + 1], [F + 1, L + 3], [l + 6, L + 6],
		[l + 3, B + 1], [r + 1, B + 3], [r + 6, R + 6]
	];

	var ctufFacelets = [
		U + 2, U + 5, U + 7,
		F + 2, F + 5, F + 7,
		r + 2, r + 5, r + 7,
		l + 2, l + 5, l + 7
	];

	var ctrlFacelets = [
		D + 2, D + 5, D + 7,
		B + 2, B + 5, B + 7,
		L + 2, L + 5, L + 7,
		R + 2, R + 5, R + 7
	];

	FtoCubie.prototype.isEqual = function(fc) {
		for (var i = 0; i < 12; i++) {
			if (this.ep[i] != fc.ep[i] || this.uf[i] != fc.uf[i] || this.rl[i] != fc.rl[i]
					|| i < 6 && (this.cp[i] != fc.cp[i] || this.co[i] != fc.co[i])) {
				return false;
			}
		}
		return true;
	}

	FtoCubie.prototype.toFaceCube = function(todiv) {
		var f = [];
		todiv = todiv || 9;
		var co = [];
		for (var i = 0; i < 6; i++) {
			co[i] = this.co[i] * 2;
		}
		mathlib.fillFacelet(cornFacelets, f, this.cp, co, todiv);
		mathlib.fillFacelet(edgeFacelets, f, this.ep, [], todiv);
		mathlib.fillFacelet(ctufFacelets, f, this.uf, null, todiv);
		mathlib.fillFacelet(ctrlFacelets, f, this.rl, null, todiv);
		return f;
	}

	FtoCubie.prototype.fromFacelet = function(facelet) {
		var count = 0;
		var f = [];
		for (var i = 0; i < 72; ++i) {
			f[i] = facelet[i];
			count += Math.pow(16, f[i]);
		}
		if (count != 0x99999999) {
			return -1;
		}
		var co = [];
		if (mathlib.detectFacelet(cornFacelets, f, this.cp, co, 9) == -1
				|| mathlib.detectFacelet(edgeFacelets, f, this.ep, [], 9) == -1) {
			return -1;
		}
		var parity = 0;
		for (var i = 0; i < 6; i++) {
			this.co[i] = co[i] >> 1;
			parity ^= this.co[i];
		}
		if (parity != 0
				|| mathlib.getNParity(mathlib.getNPerm(this.cp, 6), 6) != 0
				|| mathlib.getNParity(mathlib.getNPerm(this.ep, 12), 12) != 0) {
			return -1;
		}
		var remainCnts = [3, 3, 3, 3];
		for (var i = 0; i < 12; i++) {
			var col = f[ctufFacelets[i]];
			if (!(remainCnts[col] > 0)) {
				return -1;
			}
			this.uf[i] = col * 3 + 3 - remainCnts[col];
			remainCnts[col]--;
		}
		remainCnts = [3, 3, 3, 3];
		for (var i = 0; i < 12; i++) {
			var col = [0, 1, 3, 2][f[ctrlFacelets[i]] - 4];
			if (!(remainCnts[col] > 0)) {
				return -1;
			}
			this.rl[i] = col * 3 + 3 - remainCnts[col];
			remainCnts[col]--;
		}
		if (mathlib.getNParity(mathlib.getNPerm(this.uf, 12), 12) != 0) {
			for (var i = 0; i < 12; i++) { // swap 0 and 1 to fix parity
				this.uf[i] ^= this.uf[i] < 2 ? 1 : 0;
			}
		}
		if (mathlib.getNParity(mathlib.getNPerm(this.rl, 12), 12) != 0) {
			for (var i = 0; i < 12; i++) { // swap 0 and 1 to fix parity
				this.rl[i] ^= this.rl[i] < 2 ? 1 : 0;
			}
		}
		return this;
	}

	FtoCubie.prototype.toString = function(todiv) {
		var f = this.toFaceCube(todiv);
		var ret = '' +
			'  U8 U7 U6 U5 U4      B8 B7 B6 B5 B4\n' +
			'L4   U3 U2 U1   R8  r4   B3 B2 B1   l8\n' +
			'L5 L1   U0   R3 R7  r5 r1   B0   l3 l7\n' +
			'L6 L2 L0  R0 R2 R6  r6 r2 r0  l0 l2 l6\n' +
			'L7 L3   F0   R1 R5  r7 r3   D0   l1 l5\n' +
			'L8   F1 F2 F3   R4  r8   D1 D2 D3   l4\n' +
			'  F4 F5 F6 F7 F8      D4 D5 D6 D7 D8';
		ret = ret.replace(/([UFrlDBRL])([0-8])/g, function(m, p1, p2) {
			var i = 'UFrlDBRL'.indexOf(p1) * 9 + (~~p2);
			return 'UFrlDBRL' [~~(f[i] / 9)] + (f[i] % 9);
		});
		return ret;
	}

	FtoCubie.FtoMult = function() {
		var args = Array.from(arguments);
		var prod = args.pop() || new FtoCubie();
		return args.reduceRight((b, a) => {
			for (var i = 0; i < 6; i++) {
				prod.co[i] = a.co[b.cp[i]] ^ b.co[i];
				prod.cp[i] = a.cp[b.cp[i]];
			}
			for (var i = 0; i < 12; i++) {
				prod.ep[i] = a.ep[b.ep[i]];
				prod.uf[i] = a.uf[b.uf[i]];
				prod.rl[i] = a.rl[b.rl[i]];
			}
			return prod;
		});
	}

	function initMoveCube() {
		var rotU = new FtoCubie( //move[U]
			[1, 2, 0, 4, 5, 3], [0, 0, 0, 0, 0, 0], [2, 0, 1, 5, 3, 4, 10, 11, 6, 7, 8, 9],
			[1, 2, 0, 7, 8, 6, 10, 11, 9, 4, 5, 3], [2, 0, 1, 8, 6, 7, 11, 9, 10, 5, 3, 4]);
		var rotR = new FtoCubie( //move[R]
			[5, 0, 4, 2, 3, 1], [1, 1, 0, 1, 1, 0], [6, 5, 7, 9, 2, 10, 11, 4, 3, 8, 1, 0],
			[5, 3, 4, 8, 6, 7, 2, 0, 1, 11, 9, 10], [4, 5, 3, 7, 8, 6, 1, 2, 0, 10, 11, 9]);

		var rotUi = FtoCubie.FtoMult(rotU, rotU, null);
		var rotRi = FtoCubie.FtoMult(rotR, rotR, null);
		var rotL = FtoCubie.FtoMult(rotUi, rotR, rotU, null);
		var rotF = FtoCubie.FtoMult(rotR, rotU, rotRi, null);

		var moveCube = [];
		moveCube[0] = new FtoCubie( //moveU
			[1, 2, 0, 3, 4, 5], [0, 0, 0, 0, 0, 0], [2, 0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11],
			[1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 1, 2, 3, 6, 7, 11, 9, 8, 5, 10, 4]);
		moveCube[2] = new FtoCubie( //moveF
			[4, 1, 2, 3, 5, 0], [1, 0, 0, 0, 1, 0], [0, 1, 2, 3, 4, 6, 7, 5, 8, 9, 10, 11],
			[0, 1, 2, 4, 5, 3, 6, 7, 8, 9, 10, 11], [0, 9, 10, 3, 4, 5, 2, 7, 1, 8, 6, 11]);
		moveCube[4] = new FtoCubie( //mover
			[0, 5, 2, 1, 4, 3], [0, 1, 0, 0, 0, 1], [0, 1, 2, 3, 10, 5, 6, 7, 8, 9, 11, 4],
			[0, 1, 2, 3, 4, 5, 7, 8, 6, 9, 10, 11], [5, 3, 2, 11, 4, 10, 6, 7, 8, 9, 0, 1]);
		moveCube[6] = new FtoCubie( //movel
			[0, 1, 3, 4, 2, 5], [0, 0, 1, 1, 0, 0], [0, 1, 2, 8, 4, 5, 6, 7, 9, 3, 10, 11],
			[0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 9], [8, 1, 7, 2, 0, 5, 6, 3, 4, 9, 10, 11]);
		moveCube[8] = new FtoCubie( //moveD
			[0, 1, 2, 5, 3, 4], [0, 0, 0, 0, 0, 0], [0, 1, 2, 4, 5, 3, 6, 7, 8, 9, 10, 11],
			[0, 1, 2, 3, 9, 10, 5, 7, 4, 8, 6, 11], [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
		moveCube[10] = new FtoCubie( //moveB
			[0, 3, 1, 2, 4, 5], [0, 1, 1, 0, 0, 0], [0, 1, 10, 3, 4, 5, 6, 7, 8, 2, 9, 11],
			[0, 6, 7, 3, 4, 5, 11, 9, 8, 2, 10, 1], [0, 1, 2, 4, 5, 3, 6, 7, 8, 9, 10, 11]);
		moveCube[12] = new FtoCubie( //moveR
			[5, 0, 2, 3, 4, 1], [1, 1, 0, 0, 0, 0], [6, 1, 2, 3, 4, 5, 11, 7, 8, 9, 10, 0],
			[5, 3, 2, 8, 4, 7, 6, 0, 1, 9, 10, 11], [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 9]);
		moveCube[14] = new FtoCubie( //moveL
			[2, 1, 4, 3, 0, 5], [1, 0, 1, 0, 0, 0], [0, 8, 2, 3, 4, 5, 6, 1, 7, 9, 10, 11],
			[11, 1, 10, 2, 0, 5, 6, 7, 8, 9, 3, 4], [0, 1, 2, 3, 4, 5, 7, 8, 6, 9, 10, 11]);
		moveCube[16] = FtoCubie.FtoMult(rotU, moveCube[8], null); // moveUw = [U] * D
		moveCube[18] = FtoCubie.FtoMult(rotF, moveCube[10], null); // moveFw = [F] * B
		moveCube[20] = FtoCubie.FtoMult(rotR, moveCube[6], null); // moveRw = [R] * l
		moveCube[22] = FtoCubie.FtoMult(rotL, moveCube[4], null); // moveLw = [L] * r

		for (var i = 1; i < 24; i += 2) {
			moveCube[i] = new FtoCubie();
			FtoCubie.FtoMult(moveCube[i - 1], moveCube[i - 1], moveCube[i]);
		}

		var moveHash = [];
		for (var i = 0; i < 24; i ++) {
			moveHash[i] = moveCube[i].ep.join(',');
		}
		//init sym
		var symCube = [];
		var symMult = [];
		var symMulI = [];
		var symMulM = [];
		var symHash = [];
		var fc = new FtoCubie();
		var fc2 = new FtoCubie();
		var tmp;
		for (var s = 0; s < 12; s++) {
			symCube[s] = new FtoCubie(fc.cp, fc.co, fc.ep, fc.uf, fc.rl);
			symHash[s] = symCube[s].ep.join(',');
			symMult[s] = [];
			symMulI[s] = [];
			fc = FtoCubie.FtoMult(fc, rotU, null);
			if (s % 3 == 2) { // [F] or [R]
				fc = FtoCubie.FtoMult(fc, rotR, rotU, null);
			}
			if (s % 6 == 5) {
				fc = FtoCubie.FtoMult(fc, rotU, rotR, null);
			}
		}
		for (var i = 0; i < 12; i++) {
			for (var j = 0; j < 12; j++) {
				FtoCubie.FtoMult(symCube[i], symCube[j], fc);
				var k = symHash.indexOf(fc.ep.join(','));
				symMult[i][j] = k;
				symMulI[k][j] = i;
			}
		}
		for (var s = 0; s < 12; s++) {
			symMulM[s] = [];
			for (var j = 0; j < 8; j++) {
				FtoCubie.FtoMult(symCube[symMulI[0][s]], moveCube[j * 2], symCube[s], fc);
				var k = moveHash.indexOf(fc.ep.join(','));
				symMulM[s][j] = k >> 1;
			}
		}
		FtoCubie.moveCube = moveCube;
		FtoCubie.symCube = symCube;
		FtoCubie.symMult = symMult;
		FtoCubie.symMulI = symMulI;
		FtoCubie.symMulM = symMulM;
	};

	initMoveCube();

	function ftoPermMove(key, perm, move) {
		var ret = [];
		var movePerm = FtoCubie.moveCube[move][key];
		for (var i = 0; i < 12; i++) {
			ret[i] = perm[movePerm[i]];
		}
		return ret;
	}

	function ftoFullMove(fc, move) {
		return FtoCubie.FtoMult(fc, FtoCubie.moveCube[move], null);
	}

	function phase1EdgeHash(ep) {
		var ret = 0;
		var e3fst = -1;
		for (var i = 0; i < 12; i++) {
			if ((0x38 >> ep[i] & 1) == 0) {
				continue;
			}
			if (e3fst == -1) {
				e3fst = ep[i];
			}
			ret += ((ep[i] - e3fst + 3) % 3 + 1) << i * 2;
		}
		return ret;
	}

	function phase1CtrlHash(rl) {
		var ret = 0;
		for (var i = 0; i < 12; i++) {
			if (rl[i] < 3) {
				ret |= 1 << i;
			}
		}
		return ret;
	}

	function phase2EdgeHash(ep) {
		var edge2group = [0, 1, 2, 3, 3, 3, 0, 1, 1, 2, 2, 0];
		var groups = [[0, 6, 11], [1, 7, 8], [2, 9, 10], [3, 4, 5]];
		var ret = 0;
		var egoff = [-1, -1, -1, -1];
		for (var i = 0; i < 12; i++) {
			var g = edge2group[ep[i]];
			var gidx = groups[g].indexOf(ep[i]);
			if (egoff[g] == -1) {
				egoff[g] = gidx;
			}
			ret += (g * 4 + (gidx - egoff[g] + 3) % 3) * Math.pow(16, i);
		}
		return ret;
	}

	function phase2CtHash(ct) {
		var ret = 0;
		for (var i = 0; i < 12; i++) {
			ret |= ~~(ct[i] / 3) << (i * 2);
		}
		return ret;
	}

	function phase3EdgeHash(ep) {
		return String.fromCharCode.apply(null, ep);
	}

	function phase3CcufHash(fc) {
		return String.fromCharCode.apply(null, [].concat(fc.cp, fc.co));
	}

	function randomMoves(validMoves, len) {
		var scramble = [];
		for (var i = 0; i < len; i++) {
			scramble.push(validMoves[~~(Math.random() * validMoves.length)]);
		}
		var fc = new FtoCubie();
		for (var i = 0; i < scramble.length; i++) {
			fc = FtoCubie.FtoMult(fc, FtoCubie.moveCube[scramble[i]], null);
		}
		return [fc, scramble];
	}

	function genCkmv(moves) {
		var ckmv = [];
		var tmp1 = new FtoCubie();
		var tmp2 = new FtoCubie();
		for (var m1 = 0; m1 < moves.length; m1++) {
			ckmv[m1] = 1 << m1;
			for (var m2 = 0; m2 < m1; m2++) {
				FtoCubie.FtoMult(FtoCubie.moveCube[moves[m1]], FtoCubie.moveCube[moves[m2]], tmp1);
				FtoCubie.FtoMult(FtoCubie.moveCube[moves[m2]], FtoCubie.moveCube[moves[m1]], tmp2);
				if (tmp1.isEqual(tmp2)) {
					ckmv[m1] |= 1 << m2;
				}
			}
		}
		return ckmv;
	}

	var phase1Moves = [0, 2, 22, 6, 16, 10, 12, 14]; // keep the (D, DR) edge
	var p1epMoves = null;
	var p1rlMoves = null;
	var ckmv1 = null;
	var solv1 = null;

	var pyraSymCube = [];
	for (var i = 0; i < 12; i++) {
		pyraSymCube.push(new FtoCubie(
			FtoCubie.symCube[i].cp,
			FtoCubie.symCube[i].co,
			null,
			FtoCubie.symCube[i].uf,
			null
		));
	}

	function phase1Init() {
		var fc = new FtoCubie();
		p1epMoves = mathlib.createMoveHash(fc.ep.slice(), phase1Moves, phase1EdgeHash, ftoPermMove.bind(null, 'ep'));
		p1rlMoves = mathlib.createMoveHash(fc.rl.slice(), phase1Moves, phase1CtrlHash, ftoPermMove.bind(null, 'rl'));
		var N_P1EP = p1epMoves[0][0].length;
		var N_P1RL = p1rlMoves[0][0].length;
		DEBUG && console.log('p1ep len=' + N_P1EP + ' p1rl len=' + N_P1RL);

		ckmv1 = genCkmv(phase1Moves);
		var p1eprlPrun = [];
		mathlib.createPrun(p1eprlPrun, 0, N_P1EP * N_P1RL, 14, function(idx, move) {
			var rl = ~~(idx / N_P1EP);
			var ep = idx % N_P1EP;
			return p1rlMoves[0][move][rl] * N_P1EP + p1epMoves[0][move][ep];
		}, phase1Moves.length, 2);

		solv1 = new mathlib.Searcher(null, function(idx) {
			return mathlib.getPruning(p1eprlPrun, idx[1] * N_P1EP + idx[0]);
		}, function(idx, move) {
			return [
				p1epMoves[0][move][idx[0]],
				p1rlMoves[0][move][idx[1]]
			];
		}, 8, 2, ckmv1);
	}

	function phase1GenIdxs(fc) {
		var idxs = [];
		var syms = [];
		var fc2 = new FtoCubie();
		var fc3 = new FtoCubie();

		for (var sidx = 0; sidx < 12; sidx += 3) {
			FtoCubie.FtoMult(FtoCubie.symCube[sidx % 12], fc, fc2);
			var rot;
			for (rot = 0; rot < 12; rot++) {
				FtoCubie.FtoMult(fc2, FtoCubie.symCube[rot], fc3);
				if (fc3.ep[4] == 4) {
					break;
				}
			}
			var epidxs = [];
			var rlidxs = [];
			idxs.push([
				p1epMoves[1][phase1EdgeHash(fc3.ep)],
				p1rlMoves[1][phase1CtrlHash(fc3.rl)]
			]);
			syms.push([sidx, rot]);
		}
		return [idxs, syms];
	}

	function phase1ProcSol(sol, solsym, fc) {
		for (var i = 0; i < sol.length; i++) {
			sol[i] = phase1Moves[sol[i][0]] + sol[i][1];
		}
		var std = move2std(sol);
		for (var i = 0; i < std[0].length; i++) {
			var move = std[0][i];
			sol[i] = FtoCubie.symMulM[FtoCubie.symMulI[0][solsym[1]]][move >> 1] * 2 + (move & 1);
			fc = FtoCubie.FtoMult(fc, FtoCubie.moveCube[sol[i]], null);
		}
		solsym[1] = FtoCubie.symMulI[solsym[1]][std[1]];
		fc = FtoCubie.FtoMult(
			pyraSymCube[~~(solsym[0] / 12)], FtoCubie.symCube[solsym[0] % 12],
			fc, FtoCubie.symCube[solsym[1]], null
		);
		return [fc, sol, solsym[0], solsym[1]];
	}

	var N_PHASE1_SOLS = 1000;

	function solvePhase1(fc) {
		if (!solv1) {
			phase1Init();
		}

		var tt = $.now();
		var idxs = phase1GenIdxs(fc);
		var syms = idxs[1];
		idxs = idxs[0];

		var p1sols = [];

		var sol1s = solv1.solveMulti(idxs, 0, 12, function(sol, sidx) {
			var param = phase1ProcSol(sol.slice(), syms[sidx].slice(), fc);
			p1sols.push(param);
			return p1sols.length >= N_PHASE1_SOLS;
		});

		tt = $.now() - tt;
		for (var i = 0; i < p1sols.length; i++) {
			p1sols[i].push(tt);
		}
		return p1sols;
	}

	var phase2Moves = [0, 12, 14, 8, 10];
	var p2epMoves = null;
	var p2rlMoves = null;
	var p2ccMoves = null;
	var p2cc2ufBit = {};
	var ckmv2 = null;
	var solv2 = null;
	var P2EPRL_MAXL = 11;
	var p2symMap = [];
	var ufStd2Raw = [];
	var ufRaw2Std = [];
	var p2ufCoord = new mathlib.Coord('c', 12, [3, 3, 3, 3]);

	var cornExFacelets = [
		[U + 2, R + 2, F + 2, L + 2],
		[U + 5, B + 7, r + 5, R + 7],
		[U + 7, L + 5, l + 7, B + 5],
		[l + 2, D + 2, r + 2, B + 2],
		[F + 5, D + 7, l + 5, L + 7],
		[r + 7, D + 5, F + 7, R + 5]
	];

	function phase2CpcoHash(fc) {
		var ret = String.fromCharCode.apply(null, [].concat(fc.cp, fc.co));
		if (!(ret in p2cc2ufBit)) {
			var co = [];
			for (var i = 0; i < 6; i++) {
				co[i] = fc.co[i] * 2;
			}
			var facelet = fc.toFaceCube();
			mathlib.fillFacelet(cornExFacelets, facelet, fc.cp, co, 9);
			var fc2 = new FtoCubie().fromFacelet(facelet);
			p2cc2ufBit[ret] = phase2CtHash(fc2.uf);
		}
		return ret;
	}

	// re-color the cube s.t. uf is minimized in lexicographical order
	function phase2ufStd(uf, symMap) {
		var col1 = uf[0], col2 = -1;
		for (var i = 1; i < 12; i++) {
			if (uf[i] != col1) {
				col2 = uf[i];
				break;
			}
		}
		var sym = symMap[col1 * 4 + col2];
		for (var i = 0; i < 12; i++) {
			uf[i] = ~~(FtoCubie.symCube[sym].uf[uf[i] * 3] / 3);
		}
		return sym;
	}

	function getPhase2ufIdx(uf) {
		var ufstd = [];
		for (var i = 0; i < 12; i++) {
			ufstd[i] = ~~(uf[i] / 3);
		}
		var sym = phase2ufStd(ufstd, p2symMap);
		return ufRaw2Std[p2ufCoord.get(ufstd)] << 4 | sym;
	}

	function phase2Init() {
		var fc = new FtoCubie();
		p2epMoves = mathlib.createMoveHash(fc.ep.slice(), phase2Moves, phase2EdgeHash, ftoPermMove.bind(null, 'ep'));
		p2rlMoves = mathlib.createMoveHash(fc.rl.slice(), phase2Moves, phase2CtHash, ftoPermMove.bind(null, 'rl'));
		p2ccMoves = mathlib.createMoveHash(fc, phase2Moves, phase2CpcoHash, ftoFullMove);

		var arr = [];
		var arr2 = [];
		var p2ufMoveStd = [[], [], [], [], []];
		var ufStd2Bit = [];
		var p2ccRecol = [];
		for (var s = 0; s < 12; s++) {
			var uf = FtoCubie.symCube[s].uf;
			var col1 = ~~(uf.indexOf(0) / 3);
			var col2 = ~~(uf.indexOf(3) / 3);
			p2symMap[col1 * 4 + col2] = s;
			p2ccRecol[s] = [];
		}
		out: for (var i = 0; i < 42000; i++) {
			p2ufCoord.set(arr, i);
			for (var j = 1; j < 12; j++) {
				if (arr[j] > 1) {
					continue out;
				} else if (arr[j] == 1) {
					break;
				}
			}
			ufRaw2Std[i] = ufStd2Raw.length;
			ufStd2Raw.push(i);
		}
		for (var i = 0; i < ufStd2Raw.length; i++) {
			p2ufCoord.set(arr, ufStd2Raw[i]);
			var hash = 0;
			for (var j = 0; j < 12; j++) {
				hash |= arr[j] << (j * 2);
			}
			ufStd2Bit[i] = hash;
			for (var m = 0; m < phase2Moves.length; m++) {
				mathlib.permOriMult(arr, FtoCubie.moveCube[phase2Moves[m]].uf, arr2);
				var sym = phase2ufStd(arr2, p2symMap);
				p2ufMoveStd[m][i] = ufRaw2Std[p2ufCoord.get(arr2)] << 4 | sym;
			}
		}
		var cc2Bit = [];
		for (var key in p2ccMoves[1]) {
			var idx = p2ccMoves[1][key];
			cc2Bit[idx] = p2cc2ufBit[key];
			var cpco = [];
			for (var s = 0; s < 12; s++) {
				var sc = FtoCubie.symCube[s];
				for (var i = 0; i < 6; i++) {
					var scpi = key.charCodeAt(i);
					cpco[i] = sc.cp[scpi];
					cpco[i + 6] = sc.co[scpi] ^ key.charCodeAt(i + 6);
				}
				var hash = String.fromCharCode.apply(null, cpco);
				p2ccRecol[s][idx] = p2ccMoves[1][hash];
			}
		}

		var p2necPrun = [ // idx = (a << 2 | b) * 7 + c, a: #mismatch in U faces, b: U corners w/o U faces, c: others
			 0,99, 3, 4, 5, 6, 8,
			99, 2, 3, 4, 5, 6, 8,
			 1, 3, 4, 5, 6, 7, 8,
			 1, 3, 4, 5, 6, 7, 9,
			99, 2, 3, 4, 5, 6, 8,
			 2, 2, 4, 4, 5, 6, 8,
			 3, 3, 4, 5, 6, 7, 8,
			 3, 3, 4, 5, 6, 7, 9,
			 3, 3, 4, 5, 6, 7, 8,
			 4, 4, 4, 5, 6, 7, 8,
			 4, 4, 5, 6, 7, 8, 9,
			 4, 4, 5, 6, 7, 8, 9,
			 4, 4, 5, 6, 7, 8, 9,
			 4, 4, 5, 6, 7, 8, 9,
			 5, 5, 6, 7, 8, 9,10,
			 5, 5, 6, 7, 8, 9,10
		];

		var N_P2EP = p2epMoves[0][0].length;
		var N_P2RL = p2rlMoves[0][0].length;
		var p2eprlPrun = [];
		mathlib.createPrun(p2eprlPrun, 0, N_P2EP * N_P2RL, P2EPRL_MAXL - 2, function(idx, move) {
			var rl = ~~(idx / N_P2EP);
			var ep = idx % N_P2EP;
			return p2rlMoves[0][move][rl] * N_P2EP + p2epMoves[0][move][ep];
		}, phase2Moves.length, 2);
		ckmv2 = genCkmv(phase2Moves);

		solv2 = new mathlib.Searcher(null, function(idx) {
			var xors = ufStd2Bit[idx[3] >> 4] ^ cc2Bit[p2ccRecol[idx[3] & 0xf][idx[2]]];
			xors = (xors | xors >> 1) & 0x555555;
			var necIdx = (mathlib.bitCount(xors & 0x3f) << 2 | mathlib.bitCount(xors & 0xc0c0c0)) * 7 + mathlib.bitCount(xors & 0x3f3f00);
			return Math.max(
				Math.min(P2EPRL_MAXL, mathlib.getPruning(p2eprlPrun, idx[1] * N_P2EP + idx[0])),
				p2necPrun[necIdx]
			);
		}, function(idx, move) {
			var ufidx1 = p2ufMoveStd[move][idx[3] >> 4];
			var ufcol = FtoCubie.symMult[ufidx1 & 0xf][idx[3] & 0xf];
			return [
				p2epMoves[0][move][idx[0]],
				p2rlMoves[0][move][idx[1]],
				p2ccMoves[0][move][idx[2]],
				ufidx1 & ~0xf | ufcol,
			];
		}, phase2Moves.length, 2, ckmv2);

		if (1 != 1 && !isInWorker) {
			// code for init p2necPrun
			var p2ufPrun = [];
			var N_P2CC = p2ccMoves[0][0].length;
			var N_P2UFSTD = ufStd2Raw.length;
			var ufBit2Std = {};
			for (var i = 0; i < ufStd2Bit.length; i++) {
				ufBit2Std[ufStd2Bit[i]] = i;
			}
			var solved = [];
			for (var key in p2ccMoves[1]) {
				var ufidx = ufBit2Std[p2cc2ufBit[key]];
				if (ufidx !== undefined) {
					solved.push(ufidx * N_P2CC + p2ccMoves[1][key]);
				}
			}
			mathlib.createPrun(p2ufPrun, solved, N_P2CC * N_P2UFSTD, 13, function(idx, move) {
				var ufstd = ~~(idx / N_P2CC);
				var cc = idx % N_P2CC;
				ufstd = p2ufMoveStd[move][ufstd];
				var ufcol = ufstd & 0xf;
				ufstd >>= 4;
				cc = p2ccMoves[0][move][cc]
				return ufstd * N_P2CC + p2ccRecol[ufcol][cc];
			}, phase2Moves.length, 2);

			$.tryHashPrun = function(hashFunc) {
				var buc = new Map();
				for (var i = 0; i < N_P2CC * N_P2UFSTD; i++) {
					var hash = hashFunc(ufStd2Bit[~~(i / N_P2CC)], cc2Bit[i % N_P2CC]);
					if (!buc.has(hash)) {
						buc.set(hash, [100, -1, 0]);
					}
					var prun = mathlib.getPruning(p2ufPrun, i);
					var arr = buc.get(hash);
					arr[0] = Math.min(arr[0], prun);
					arr[1] = Math.max(arr[1], prun);
					arr[2]++;
				}
				var cnt = 0;
				var csum = 0;
				var bcnt = 0;
				for (var [k, arr] of buc) {
					bcnt++;
					cnt += arr[2];
					csum += arr[2] * arr[0];
				}
				console.log(JSON.stringify(Object.fromEntries(buc)));
				console.log('bcnt=', bcnt);
				console.log('avg: ', csum / cnt);
			}

			$.tryHashPrun(function(ufbit, ccbit) {
				var xors = ufbit ^ ccbit;
				xors = (xors | xors >> 1) & 0x55555555;
				return (mathlib.bitCount(xors & 0x3f) << 2 | mathlib.bitCount(xors & 0xc0c0c0)) * 7 + mathlib.bitCount(xors & 0x3f3f00);
			});
		}
	}

	function solvePhase2(solvInfos) {
		if (!solv2) {
			phase2Init();
		}
		var tt = $.now();
		var idxs = [];
		for (var i = 0; i < solvInfos.length; i++) {
			idxs.push([
				p2epMoves[1][phase2EdgeHash(solvInfos[i][0].ep)],
				p2rlMoves[1][phase2CtHash(solvInfos[i][0].rl)],
				p2ccMoves[1][phase2CpcoHash(solvInfos[i][0])],
				getPhase2ufIdx(solvInfos[i][0].uf)
			]);
		}
		var sol2s = solv2.solveMulti(idxs, 0, 25);
		var sol = sol2s[0];
		var src = sol2s[1];
		var solvInfo = solvInfos[src];
		var fc = solvInfo[0];
		for (var i = 0; i < sol.length; i++) {
			var move = phase2Moves[sol[i][0]] + sol[i][1];
			sol[i] = FtoCubie.symMulM[FtoCubie.symMulI[0][solvInfo[3]]][move >> 1] * 2 + (move & 1);
			fc = FtoCubie.FtoMult(fc, FtoCubie.moveCube[move], null);
		}
		return [fc, sol, solvInfo[2], solvInfo[3], src, $.now() - tt];
	}

	var phase3Moves = [8, 10, 12, 14];
	var p3epMoves = null;
	var p3ufMoves = null;
	var p3epPrun = null;
	var p3ufPrun = null;
	var ckmv3 = null;
	var solv3 = null;

	function phase3Init() {
		var fc = new FtoCubie();
		p3epMoves = mathlib.createMoveHash(fc.ep.slice(), phase3Moves, phase3EdgeHash, ftoPermMove.bind(null, 'ep'));
		p3ufMoves = mathlib.createMoveHash(new FtoCubie(), phase3Moves, phase3CcufHash, ftoFullMove);
		p3epPrun = [];
		p3ufPrun = [];
		mathlib.createPrun(p3epPrun, 0, 81, 14, p3epMoves[0], 4, 2);
		mathlib.createPrun(p3ufPrun, 0, 11520, 14, p3ufMoves[0], 4, 2);
		ckmv3 = genCkmv(phase3Moves);

		solv3 = new mathlib.Searcher(null, function(idx) {
			return Math.max(
				mathlib.getPruning(p3epPrun, idx[0]),
				mathlib.getPruning(p3ufPrun, idx[1])
			);
		}, function(idx, move) {
			return [p3epMoves[0][move][idx[0]], p3ufMoves[0][move][idx[1]]];
		}, 4, 2, ckmv3);
	}

	function solvePhase3(solvInfo) {
		var fc = solvInfo[0];
		if (!p3epPrun) {
			phase3Init();
		}

		var tt = $.now();
		var p3epidx = p3epMoves[1][phase3EdgeHash(fc.ep)];
		var p3ufidx = p3ufMoves[1][phase3CcufHash(fc)];

		var sol = solv3.solve([p3epidx, p3ufidx], 0, 25);

		for (var i = 0; i < sol.length; i++) {
			var move = phase3Moves[sol[i][0]] + sol[i][1];
			sol[i] = FtoCubie.symMulM[FtoCubie.symMulI[0][solvInfo[3]]][move >> 1] * 2 + (move & 1);

			fc = FtoCubie.FtoMult(fc, FtoCubie.moveCube[move], null);
		}
		return [fc, sol, solvInfo[2], solvInfo[3], $.now() - tt];
	}

	// convert wide moves to face moves
	function move2std(moves) {
		var sym = 0;
		var ret = [];
		// Uw = [U] * D, Fw = [F] * B, Rw = [R] * l, Lw = [L] * r
		var w2axis = [4, 5, 3, 2];
		var w2rot = [1, 10, 5, 11];
		for (var i = 0; i < moves.length; i++) {
			var rot = 0;
			var axis = moves[i] >> 1;
			var pow = moves[i] & 1;
			if (axis >= 8) {
				rot = w2rot[axis - 8];
				axis = w2axis[axis - 8];
			}
			if (!pow) {
				rot = FtoCubie.symMult[rot][rot];
			}
			ret.push(FtoCubie.symMulM[sym][axis] * 2 + pow);
			sym = FtoCubie.symMult[rot][sym];
		}
		return [ret, sym];
	}

	function applyMoves(fc, moves) {
		for (var i = 0; i < moves.length; i++) {
			fc = FtoCubie.FtoMult(fc, FtoCubie.moveCube[moves[i]], null);
		}
		return fc;
	}

	var move2str = ["U", "U'", "F", "F'", "r", "r'", "l", "l'", "D", "D'", "B", "B'", "R", "R'", "L", "L'"]

	function prettyMoves(moves) {
		var buf = [];
		for (var i = 0; i < moves.length; i++) {
			buf[i] = move2str[moves[i]];
		}
		return buf.join(' ').replace(/l/g, 'BL').replace(/r/g, 'BR');
	}

	function FtoSolver() {}

	FtoSolver.prototype.solveFto = function(fc, invSol) {
		if (!solv1) {
			var tt = $.now();
			phase1Init();
			phase2Init();
			phase3Init();
			DEBUG && console.log('[ftosolver] init time:', $.now() - tt);
		}
		var solvInfos = solvePhase1(fc);

		var solvInfo2 = solvePhase2(solvInfos);

		var solvInfo1 = solvInfos[solvInfo2[4]];
		this.sol1 = solvInfo1[1].slice();
		this.tt1 = solvInfo1[4];
		var sym1Idx = solvInfo1[2];

		this.sol2 = solvInfo2[1].slice();
		this.tt2 = solvInfo2[5];
		solvInfo2[0] = FtoCubie.FtoMult(pyraSymCube[FtoCubie.symMulI[0][~~(sym1Idx / 12)]], solvInfo2[0], null);

		var solvInfo3 = solvePhase3(solvInfo2);
		this.sol3 = solvInfo3[1].slice();
		this.tt3 = solvInfo3[4];

		var sol = [].concat(this.sol1, this.sol2, this.sol3);
		if (invSol) {
			for (var i = 0; i < sol.length; i++) {
				sol[i] ^= 1;
			}
			sol.reverse();
		}
		return prettyMoves(sol);
	}

	var solver = new FtoSolver();

	function solveTest(n_moves) {
		var solvInfo = randomMoves([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], n_moves);

		var scramble = prettyMoves(solvInfo[1].slice());
		var solution = solver.solveFto(solvInfo[0]);

		var fc = solvInfo[0];
		DEBUG && console.log('scrambled state\n', fc.toString(1));
		fc = applyMoves(fc, solver.sol1);
		DEBUG && console.log('after phase 1 (' + prettyMoves(solver.sol1) + '):\n', fc.toString(1));
		fc = applyMoves(fc, solver.sol2);
		DEBUG && console.log('after phase 2 (' + prettyMoves(solver.sol2) + '):\n', fc.toString(1));
		fc = applyMoves(fc, solver.sol3);
		DEBUG && console.log('after phase 3 (' + prettyMoves(solver.sol3) + '):\n', fc.toString(1));

		var facelets = fc.toFaceCube();
		var isSolved = true;
		out: for (var i = 0; i < 8; i++) {
			for (var j = 1; j < 9; j++) {
				if (facelets[i * 9 + j] != facelets[i * 9]) {
					isSolved = false;
					break out;
				}
			}
		}
		if (!isSolved) {
			console.log('error, FTO not solved!!!');
		}

		DEBUG && console.log(scramble, solution);
		return [
			solver.sol1.length + solver.sol2.length + solver.sol3.length,
			solver.sol1.length,
			solver.sol2.length,
			solver.sol3.length,
			solver.tt1,
			solver.tt2,
			solver.tt3
		];
	}

	function testbench(ntest) {
		ntest = ntest || 100;
		var cumlen = [];
		for (var nsolv = 0; nsolv < ntest; nsolv++) {
			var lengths = solveTest(200);
			for (var i = 0; i < lengths.length; i++) {
				cumlen[i] = (cumlen[i] || 0) + lengths[i];
			}
			console.log('AvgL: ', cumlen[0] / (nsolv + 1));
		}
		console.log('AvgL1:', cumlen[1] / ntest);
		console.log('AvgL2:', cumlen[2] / ntest);
		console.log('AvgL3:', cumlen[3] / ntest);
		console.log('AvgT1:', cumlen[4] / ntest);
		console.log('AvgT2:', cumlen[5] / ntest);
		console.log('AvgT3:', cumlen[6] / ntest);
	}

	function solveFacelet(facelet, invSol) {
		var fc = new FtoCubie();
		if (fc.fromFacelet(facelet) == -1) {
			return "FTO Solver ERROR!";
		}
		return solver.solveFto(fc, invSol);
	}

	return {
		solveFacelet: solveFacelet,
		FtoCubie: FtoCubie,
		testbench: DEBUG && testbench
	};
})();

;
(function() {
	"use strict";

	function getRandomScramble(solvedEdge, solvedCenter, solvedCorner) {
		var fc = new ftosolver.FtoCubie();
		if (!solvedEdge) {
			fc.ep = mathlib.rndPerm(12, true);
		}
		if (!solvedCenter) {
			fc.uf = mathlib.rndPerm(12, true);
			fc.rl = mathlib.rndPerm(12, true);
		}
		if (!solvedCorner) {
			fc.cp = mathlib.rndPerm(6, true);
			mathlib.setNOri(fc.co, mathlib.rn(32), 6, -2);
		}
		return ftosolver.solveFacelet(fc.toFaceCube(), true);
	}

	function getLNTScramble(ufs) {
		var solved = false;
		var nCorn = ufs.length >> 1;
		var fc = new ftosolver.FtoCubie();
		var cp, co, uf;
		do {
			cp = mathlib.rndPerm(nCorn, true);
			co = mathlib.setNOri([], mathlib.rn(1 << nCorn >> 1), nCorn, -2);
			uf = mathlib.rndPerm(ufs.length, true);
			solved = true;
			for (var i = 0; i < ufs.length; i++) {
				solved = solved && (~~(ufs[uf[i]] / 3) == ~~(ufs[i] / 3));
			}
			for (var i = 0; i < nCorn; i++) {
				solved = solved && cp[i] == i && co[i] == 0;
			}
		} while (solved);
		for (var i = 0; i < nCorn; i++) {
			fc.cp[i] = cp[i];
			fc.co[i] = co[i];
		}
		for (var i = 0; i < ufs.length; i++) {
			fc.uf[ufs[i]] = ufs[uf[i]];
		}
		return ftosolver.solveFacelet(fc.toFaceCube(), true);
	}

	function getTCPScramble() {
		var fc = new ftosolver.FtoCubie();
		var cp, co, uf;
		var ufs = [1, 2, 3, 7, 11];
		do {
			cp = mathlib.rndPerm(3, true);
			co = [0].concat(mathlib.setNOri([], mathlib.rn(2), 2, -2));
			uf = mathlib.rndPerm(5, true);
		} while (ufs[uf[0]] < 3 || ufs[uf[1]] < 3);
		for (var i = 0; i < 3; i++) {
			fc.cp[i] = cp[i];
			fc.co[i] = co[i];
		}
		for (var i = 0; i < ufs.length; i++) {
			fc.uf[ufs[i]] = ufs[uf[i]];
		}
		return ftosolver.solveFacelet(fc.toFaceCube(), true);
	}

	scrMgr.reg('ftoso', getRandomScramble.bind(null, false, false, false))
		('ftol3t', getLNTScramble.bind(null, [0, 1, 2, 3, 7, 11]))
		('ftol4t', getLNTScramble.bind(null, [0, 1, 2, 3, 6, 7, 9, 11]))
		('ftotcp', getTCPScramble)
		('ftoedge', getRandomScramble.bind(null, false, true, true))
		('ftocent', getRandomScramble.bind(null, true, false, true))
		('ftocorn', getRandomScramble.bind(null, true, true, false));
})();
