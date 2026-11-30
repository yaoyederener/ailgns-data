// Announce accepted plays using the same main rank the table uses to compare them.
(function () {
  "use strict";
  const ranks = ["三", "四", "五", "六", "七", "八", "九", "十", "勾", "圈", "凯", "尖", "二", "小王", "大王"];
  const shapeCalls = {
    "顺子": "顺子",
    "连对": "连对",
    "三带一": "三带一",
    "三带对": "三带一对",
    "飞机": "飞机",
    "飞机带单": "飞机带单",
    "飞机带对": "飞机带对",
    "四带二": "四带二",
    "四带两对": "四带两对",
    "炸弹": "炸弹",
    "王炸": "王炸"
  };

  window.DdzPlayCall = function (cards, move) {
    if (!cards.length) return "不出";
    if (!move) return "";
    const rank = ranks[move.high];
    switch (move.name) {
      case "单张": return rank;
      case "对子": return "对" + rank;
      case "三张": return "三个" + rank;
      default: return shapeCalls[move.name] || "";
    }
  };
})();
