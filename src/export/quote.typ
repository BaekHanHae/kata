#let quote = json(bytes(sys.inputs.at("quote")))
#set document(title: "御見積書")
#set page(paper: "a4", margin: (x: 23mm, y: 22mm))
#set text(font: "Noto Sans CJK JP", size: 10pt, lang: "ja", fill: rgb("#202935"))
#set par(leading: 0.65em)

#text(size: 26pt, fill: rgb("#203a52"))[御見積書]
#v(4mm)
#line(length: 100%, stroke: 0.7pt + rgb("#203a52"))
#v(5mm)
#text[件名：]#text(quote.title)
#linebreak()
#text[取引先：]#text(quote.customer)
#linebreak()
#text[有効期限：]#text(quote.expiry)
#v(8mm)
#table(
  columns: (12mm, 1fr, 24mm, 44mm),
  align: (center, left, right, right),
  inset: 8pt,
  stroke: (x: none, y: 0.5pt + rgb("#d6dee5")),
  fill: (x, y) => if y == 0 { rgb("#edf2f6") },
  [No.], [品目], [数量], [単価 JPY],
  ..quote.items.enumerate().map(((index, item)) => (
    text(str(index + 1) + "."), text(item.name), text("× " + item.quantity), text("¥ " + item.price),
  )).flatten(),
)
#v(7mm)
#align(right, block(breakable: false)[
  小計 JPY #text(quote.subtotal)
  #linebreak()
  消費税 JPY #text(quote.tax)
  #linebreak()
  #text(size: 15pt, fill: rgb("#203a52"))[合計 JPY #text(quote.total)]
])
