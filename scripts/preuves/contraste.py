"""Contraste WCAG 2 des textes de l'app : minimum 4,5 pour un texte normal (niveau AA)."""
def lum(h):
    v=[int(h[i:i+2],16)/255 for i in (1,3,5)]
    v=[x/12.92 if x<=.03928 else ((x+.055)/1.055)**2.4 for x in v]
    return .2126*v[0]+.7152*v[1]+.0722*v[2]
def ratio(a,b):
    x,y=sorted((lum(a),lum(b)),reverse=True); return (x+.05)/(y+.05)
for nom,avant,apres,fond in [
    ('Texte principal','#202B29','#202B29','#F5F4F0'),('Texte secondaire sur le fond','#77817B','#5C6660','#F5F4F0'),
    ('Texte secondaire sur carte','#77817B','#5C6660','#FFFFFF'),('Badge d’avertissement','#AC6D2F','#8A5420','#F8ECDA'),
    ('Message de connexion','#876742','#6F5231','#F6EEDD'),('Onglet inactif','#929B90','#626B60','#FFFFFF'),
    ('Sous-titre de la pièce','#6C7C69','#52614F','#EAEFE2'),('Bouton principal','#FFFFFF','#FFFFFF','#266454')]:
    a,b=ratio(avant,fond),ratio(apres,fond)
    print(f'{nom:32} avant {a:5.2f} {"OK " if a>=4.5 else "NON"}  après {b:5.2f} {"OK" if b>=4.5 else "NON"}')
