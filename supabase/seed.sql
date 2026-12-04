-- Datos iniciales de Ikigai. Carta 2025 tomada del PDF del restaurante.
-- Precios en pesos colombianos con impuesto al consumo del 8% incluido.

insert into public.configuracion (id, nombre_negocio, propina_sugerida, impuesto_consumo, direccion, ciudad)
values (1, 'Ikigai Fusion Food', 10, 8, 'Transversal 31 Sur # 32D-70, Zona 2', 'Envigado, Antioquia') on conflict (id) do nothing;

-- Mesas: 10 adentro, 2 afuera y los canales que funcionan como mesas
insert into public.mesas (nombre, tipo, zona, orden) values
  ('Mesa 1', 'mesa', 'Adentro', 1),
  ('Mesa 2', 'mesa', 'Adentro', 2),
  ('Mesa 3', 'mesa', 'Adentro', 3),
  ('Mesa 4', 'mesa', 'Adentro', 4),
  ('Mesa 5', 'mesa', 'Adentro', 5),
  ('Mesa 6', 'mesa', 'Adentro', 6),
  ('Mesa 7', 'mesa', 'Adentro', 7),
  ('Mesa 8', 'mesa', 'Adentro', 8),
  ('Mesa 9', 'mesa', 'Adentro', 9),
  ('Mesa 10', 'mesa', 'Adentro', 10),
  ('Mesa 11', 'mesa', 'Afuera', 11),
  ('Mesa 12', 'mesa', 'Afuera', 12),
  ('Rappi', 'rappi', 'Plataformas', 20),
  ('DiDi', 'didi', 'Plataformas', 21),
  ('Para llevar', 'llevar', 'Plataformas', 22);

-- Barrios de ejemplo. El restaurante pone los reales en la app del dueño.
-- El costo solo se usa cuando el cálculo por distancia no está activo.
insert into public.zonas_domicilio (nombre, costo, orden) values
  ('Centro', 6000, 1),
  ('El Prado', 7100, 2),
  ('La Floresta', 8100, 3),
  ('San Fernando', 9000, 4),
  ('Los Alpes', 10800, 5),
  ('Otro barrio', 8000, 99);

insert into public.categorias (nombre, descripcion, orden) values ('Entradas', null, 1);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Entradas'), 'Baos de pollo a la naranja', 'Pan bao relleno de pollo a la naranja, baby rúgula, queso crema y puerro caramelizado.', 25000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Entradas'), 'Gyozas de queso y albahaca', 'Empanaditas japonesas rellenas de crema 4 quesos y albahaca fresca, acompañado con reducción de balsámico.', 27000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Entradas'), 'Baos de camarones crispy', 'Pan bao relleno de camarón crispy, baby rúgula, queso crema y sweet chilli.', 28000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Entradas'), 'Ikigai cheese kani', 'Palmitos de cangrejo apanados y rellenos de queso crema, bañados en salsa anguila.', 21000, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Entradas'), 'Baos dinamita', 'Pan bao relleno con crema dinamita de kanikama, masago y aguacate.', 21000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Entradas'), 'Mini Ikigai crab burger', '3 hamburguesas mini de kanicrab, pan artesanal, lechuga, tomate, queso colby jack, puerro caramelizado y salsa anguila.', 38000, null, '{}', 6),
  ((select id from public.categorias where nombre = 'Entradas'), 'Camarones crispy', 'Camarones apanados y sazonados en finas hierbas, bañados en salsa sweet chilli.', 28000, null, '{}', 7),
  ((select id from public.categorias where nombre = 'Entradas'), 'Edamames', 'Granos de soya en su vaina salteados en aceite de oliva y sal gruesa.', 20000, null, '{}', 8),
  ((select id from public.categorias where nombre = 'Entradas'), 'Gyozas de camarón', 'Empanaditas japonesas rellenas de vegetales y camarón, acompañadas de salsa anguila.', 26000, null, '{}', 9),
  ((select id from public.categorias where nombre = 'Entradas'), 'Calamares crispy', 'Deliciosos anillos de calamar apanados y bañados en salsa de anguila y limón.', 28000, null, '{}', 10);

insert into public.categorias (nombre, descripcion, orden) values ('Rollos de festival', 'Rollos premiados en festivales de sushi', 2);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Sao Paulo', 'Rollo apanado relleno de kanikama, queso crema y camarón, con topping de crema de salmón y queso crema al mejor estilo paulista.', 49000, null, '{festival}', 1),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Tamashi roll', 'Rollo participante del Sushi Master 2023, relleno de salmón, aguacate, vegetales tempura, kanikama crispy y topping de salsa dulce de queso crema y kani crispy desmechado.', 48900, null, '{festival}', 2),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Kibou roll', 'Rollo participante del Sushi Master 2024, relleno de mix de kani, camarón tempura, queso crema, aguacate y platanito, con topping de salsa dulce de maracuyá y queso crema, hilos de vermicelli, caviar de maracuyá y brotes de tempura. Rollo apanado.', 49900, null, '{festival}', 3),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Koraru roll', 'Rollo relleno de langostino crispy, mix de cangrejo y aguacate, topping de wakame salad, salmón fresco y falso coral, decorado con flores comestibles.', 51000, null, '{festival}', 4),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Niwa roll', 'Rollo relleno de mix de cangrejo, anillo de calamar apanado, aguacate, topping de caviar masago, ajonjolí mix y sweet chilli con una decoración de flores comestibles y centro de salmón a la naranja.', 49900, null, '{festival}', 5);

insert into public.categorias (nombre, descripcion, orden) values ('Rollos Ikigai', 'Rollos de autor', 3);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Togarashi roll', 'Rollo relleno de camarón tempura, aguacate y tentáculos de calamar, con topping de mix de cangrejo, togarashi jalapeño y totopos de wonton.', 47900, 25000, '{picante3}', 1),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Unagui roll', 'Rollo relleno con langostino tempura, kanikama y queso crema, con topping de anguila y aguacate, bañado en salsa de anguila y mix de ajonjolí.', 51000, 27000, '{}', 2),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Ikigai sushi roll', 'Rollo apanado relleno de salmón, kanikama, aguacate, queso crema, camarón tempura y masago.', 45000, 25000, '{}', 3),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Wakame roll', 'Rollo relleno de mix de cangrejo, wakame salad, camarones tempura, con topping de chispas de tempura y sweet chilli.', 47000, 25000, '{}', 4),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Tuna shitake roll', 'Rollo relleno de camarones tempura, mix de kani crab y topping de atún fresco y salsa de hongos con toque de togarashi y katsubushi.', 48000, 25000, '{picante1}', 5),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Mokuteki roll', 'Rollo relleno de camarones escalfados, queso crema y aguacate, con topping de salmón fresco y mix de ajonjolí.', 48500, 25000, '{recomendado}', 6),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Rainbow tartar', 'Rollo relleno de mix de cangrejo, aguacate y topping de tartar de salmón, tartar de atún y tartar de aguacate.', 43000, 25000, '{}', 7),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Oishi roll', 'Rollo relleno de camarones tempura, kanikama, queso crema y aguacate, con un topping de madurito y queso crema flameado.', 43500, 25000, '{recomendado}', 8),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Tokyo roll', 'Rollo relleno de anguila, kanikama, aguacate y queso crema, con topping de salmón fresco.', 51000, 27000, '{}', 9),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Limeño roll', 'Rollo relleno de tilapia apanada y sazonada en finas hierbas, aguacate y topping de ceviche de pescado blanco.', 44500, 25000, '{}', 10),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Ocean drive', 'Alga nori por fuera. Rollo relleno de salmón fresco, atún fresco, kanikama, langostinos escalfados y aguacate.', 51000, 27000, '{}', 11),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Black fire roll', 'Rollo relleno de mix de cangrejo, queso crema, aguacate, con topping de kanikama y chispas de tempura, bañado en 3 salsas: sriracha, mayo spicy y anguila.', 44000, 25000, '{picante3}', 12),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Hissu roll', 'Rollo relleno de kanikama, chispas de tempura, queso crema, aguacate, con topping de salmón fresco y salmón flameado.', 47000, 25000, '{}', 13);

insert into public.categorias (nombre, descripcion, orden) values ('Rollos clásicos', null, 4);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'California', 'Rollo relleno con aguacate, kanikama, queso crema y pepino, con topping de masago y ajonjolí.', 36000, 20000, '{}', 1),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Osaki roll', 'Rollo relleno de salmón, palmito crispy, vegetales tempura y aguacate, bañado con una salsa de queso crema dulce y decorado con flores comestibles.', 38000, 21000, '{}', 2),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Philadelphia', 'Rollo relleno de salmón, aguacate y queso crema, con topping de masago y ajonjolí.', 39000, 20000, '{}', 3),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Spicy tuna roll', 'Rollo relleno con tartar de atún picante, aderezado en aceite de ajonjolí y cebollín fresco.', 42000, 25000, '{picante2}', 4),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Rainbow roll', 'Rollo relleno de aguacate, mix de cangrejo con topping de atún, salmón, kanikama y aguacate.', 44000, 25000, '{}', 5),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Dragon roll', 'Rollo relleno de camarones tempura, kanikama, queso crema, con topping de aguacate y salsa spicy mayo flambeada.', 42000, 25000, '{}', 6),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Tuna lover', 'Rollo relleno de atún fresco, kanikama, queso y aguacate.', 43000, 25000, '{}', 7),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Ikiru roll', 'Rollo relleno de calamar crispy, queso crema, vegetales tempura, madurito, con topping de spicy mayo.', 35000, 20000, '{picante1}', 8),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Camarón tempura fry roll', 'Rollo apanado relleno de camarones tempura, kanikama y queso crema.', 43000, 25000, '{recomendado}', 9),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Langostino crispy roll', 'Rollo relleno de langostino crispy, aguacate y queso crema, con topping de puerro caramelizado.', 45000, 25000, '{}', 10),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Salmón tempura fry roll', 'Rollo apanado relleno de salmón fresco, kanikama y queso crema.', 43000, 25000, '{}', 11);

insert into public.categorias (nombre, descripcion, orden) values ('Otras especialidades', null, 5);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Crispy chicken burger', 'Pechuga de pollo crispy, pan artesanal, lechuga, tomate, puerro caramelizado y queso colby jack, acompañada de papas fritas.', 35000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Ikigai crab burger', 'Hamburguesa de kani crab, pan artesanal, lechuga, tomate, puerro caramelizado y queso colby jack, acompañada de papas fritas.', 39000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Costillas BBQ', '300 gr de costillas ahumadas bañadas en salsa BBQ o BBQ sriracha, acompañadas de papas fritas.', 38500, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Ceviche mixto', 'Pescado blanco, camarón, anillos de calamar, cebolla roja y cilantro, bañado en leche de tigre, acompañado de maíz tostado y aguacate.', 42500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Korean chicken burger', 'Pan artesanal, pollo crispy bañado en sweet chilli sobre una cama de coleslaw salad, acompañada de papas fritas.', 35000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Salmón parrilla', 'Salmón en salsa de camarón acompañado de ensalada Ikigai.', 43000, null, '{}', 6);

insert into public.categorias (nombre, descripcion, orden) values ('Ensaladas', null, 6);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Ensalada tataki', 'Mix de lechuga y rúgula, tomate cherry, puerro caramelizado, champiñones frescos, parmesano, crotones y lonjas de atún al estilo tataki.', 40000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Salmón salad', 'Mix de lechuga y rúgula, crotones, tomate cherry, champiñones frescos, puerro caramelizado y filete de salmón a la plancha.', 42000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Ensalada de alga', 'Wakame salad y kanikama, coronada con masago y mix de ajonjolí.', 30000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Ensalada Ikigai', 'Mix de lechuga y rúgula, champiñones frescos, tomate cherry, puerro caramelizado y parmesano.', 10000, null, '{}', 4);

insert into public.categorias (nombre, descripcion, orden) values ('Nigiris', null, 7);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Nigiris'), 'Mix de nigiris x6', '2 de anguila, 2 de salmón y 2 de atún.', 49000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Nigiris'), 'Nigiris de salmón x3', null, 29900, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Nigiris'), 'Nigiris de atún x3', null, 29900, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Nigiris'), 'Nigiris de anguila x3', null, 31000, null, '{}', 4);

insert into public.categorias (nombre, descripcion, orden) values ('Ramen y bowls', null, 8);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Ramen de pollo crispy', 'Caldo ramen, pasta noodles, huevo cocido, vegetales de temporada, maíz dulce y pollo crispy en salsa sweet chilli.', 42000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Ramen sea food', 'Caldo ramen, pasta noodles, huevo cocido, vegetales de temporada, camarones, mejillones negros y langostino.', 48000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Ramen de cerdo', 'Caldo ramen, pasta noodles, vegetales de temporada, huevo cocido y cerdo en salsa hoisin.', 42000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl de camarones picantes', 'Base de arroz de sushi, camarones salteados en salsa sriracha, aguacate, edamame, zanahoria fresca, repollo morado y maíz tierno.', 39000, null, '{picante1}', 4),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl de salmón poke', 'Cubos de salmón fresco, base de arroz de sushi, aguacate, repollo morado, madurito y zanahoria con topping de puerro caramelizado.', 39000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl pollo picante', 'Cubos de pechuga de pollo salteados en sriracha, base de arroz de sushi, edamames, aguacate, maíz tierno, zanahoria y puerro caramelizado.', 39000, null, '{picante1}', 6),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl salmón', 'Base de arroz de sushi, cubos de salmón salteados, aguacate, edamames, repollo morado y zanahoria con topping de puerro caramelizado.', 39000, null, '{}', 7);

insert into public.categorias (nombre, descripcion, orden) values ('Arroz wok', null, 9);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok de pollo', 'Arroz salteado al wok con pollo y vegetales frescos: calabacín, zanahoria, pimentón, zuquini verde y zuquini amarillo.', 35000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok mixto', 'Arroz salteado al wok con camarones, pollo y solomito, vegetales frescos: calabacín, zanahoria, pimentón, zuquini verde y zuquini amarillo.', 44000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok vegano', 'Arroz salteado al wok con vegetales frescos: calabacín, zanahoria, pimentón, zuquini verde y zuquini amarillo.', 30000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok de mariscos', 'Arroz salteado al wok con langostinos, camarón, anillos de calamar, mejillones y vegetales frescos.', 49000, null, '{}', 4);

insert into public.categorias (nombre, descripcion, orden) values ('Combos', 'Escribe en la nota qué rollos y bebidas elige el cliente', 10);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Combos'), 'Combo Isso', 'Ideal para 2 personas. 1 cheese kani de entrada, 4 medios rollos clásicos y 2 sodas Hatsu o 2 Pepsi.', 105000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Combos'), 'Combo Ikigai', 'Ideal para 2 o 3 personas. Entradas: 1 cheese kani, 1 camarones crispy y 1 mini burger x3. Rollos: 1 rollo clásico y 1 rollo Ikigai o festival. Bebidas: 2 té Hatsu o 2 sodas Hatsu.', 175000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Combos'), 'Combo Tomodashi', 'Ideal para 6 personas. Entradas: 1 camarones crispy, 1 cheese kani, 2 mini crab de 6 unidades y 1 mix de nigiris x6. Rollos: 3 medios rollos clásicos y 3 medios rollos Ikigai o festival. Bebidas: 3 té Hatsu y 3 sodas Hatsu.', 302500, null, '{}', 3);

insert into public.categorias (nombre, descripcion, orden) values ('Menú infantil', null, 11);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Madurito roll 5 piezas', 'Rollo relleno de kanikama, queso crema y aguacate con un topping de madurito.', 20900, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Fish strips', 'Palitos de pesca blanca apanados acompañados de papitas a la francesa.', 21900, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Chicken tenders', 'Tiras de pollo apanadas acompañadas de papitas a la francesa.', 21900, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Penne Alfredo', 'Pasta corta bañada en salsa Alfredo y queso parmesano.', 19000, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Mini chicken burger', '2 mini burger de pechuga de pollo apanada, tomate, lechuga, queso holandés y puerro caramelizado.', 21900, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Adición papitas a la francesa', null, 9900, null, '{}', 6);

insert into public.categorias (nombre, descripcion, orden) values ('Postres', null, 12);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Postres'), 'Choki cake', 'Porción de torta cremosa de chocolate con helado.', 23000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Postres'), 'Ikigai cheese cake', 'Fry cheese cake sobre una cama de galletas acompañado de helado y salsa de chocolate.', 23000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Postres'), 'Cheese cake frutos rojos', 'Porción de cheese cake bañado en salsa de frutos rojos en una cama de galleta.', 20000, null, '{}', 3);

insert into public.categorias (nombre, descripcion, orden) values ('Sodas saborizadas', 'Bretaña', 13);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda michelada', null, 9000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de maracuyá', null, 11500, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de tamarindo', null, 12500, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de sandía', null, 11500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de lychee', null, 12500, null, '{}', 5);

insert into public.categorias (nombre, descripcion, orden) values ('Limonadas y jugos', null, 14);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada de hierbabuena', null, 9500, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada de coco', null, 9500, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada natural', null, 8000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada de cereza', null, 9500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de mango', null, 9500, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de mandarina', null, 9500, null, '{}', 6),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de fresa', null, 9500, null, '{}', 7),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de maracuyá', null, 8000, null, '{}', 8),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de mango maracuyá', null, 10500, null, '{}', 9),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de fresa mandarina', null, 10500, null, '{}', 10);

insert into public.categorias (nombre, descripcion, orden) values ('Otras bebidas', null, 15);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Té Hatsu 400 ml', null, 11500, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Pepsi regular 400 ml', null, 7500, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Pepsi zero 400 ml', null, 7500, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Manzana Postobón', null, 7500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Botella de agua Hatsu 300 ml', null, 6000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Soda Hatsu', null, 7500, null, '{}', 6),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Colombiana', null, 7500, null, '{}', 7),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Copa de sangría', null, 24900, null, '{}', 8),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Jarra de sangría', null, 99000, null, '{}', 9);

insert into public.categorias (nombre, descripcion, orden) values ('Cervezas', null, 16);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Heineken', null, 11000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza 3 Cordilleras', null, 11000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Sol', null, 11000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Asahi', null, 16000, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Stella Artois', null, 12000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Corona', null, 12000, null, '{}', 6);

insert into public.categorias (nombre, descripcion, orden) values ('Margaritas', '2x1 todos los días', 17);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Margaritas'), 'Margaritas 2x1', 'Dos margaritas por $39.500. Sabores: coco, maracuyá, kiwi, tamarindo o tradicional. Escribe en la nota los sabores.', 39500, null, '{recomendado}', 1);

-- Fotos de la carta
-- Grupos de la portada de la app
update public.categorias set grupo = 'Rollos' where nombre in ('Rollos de festival', 'Rollos Ikigai', 'Rollos clásicos');
update public.categorias set grupo = 'Especialidades' where nombre in ('Otras especialidades', 'Nigiris');
update public.categorias set grupo = 'Ramen, bowls y wok' where nombre in ('Ramen y bowls', 'Arroz wok');
update public.categorias set grupo = 'Bebidas' where nombre in ('Sodas saborizadas', 'Limonadas y jugos', 'Otras bebidas', 'Cervezas', 'Margaritas');

update public.categorias set imagen_url = '/fotos/entradas.webp' where nombre = 'Entradas';
update public.categorias set imagen_url = '/fotos/festival.webp' where nombre = 'Rollos de festival';
update public.categorias set imagen_url = '/fotos/autor.webp' where nombre = 'Rollos Ikigai';
update public.categorias set imagen_url = '/fotos/clasicos.webp' where nombre = 'Rollos clásicos';
update public.categorias set imagen_url = '/fotos/especialidades.webp' where nombre = 'Otras especialidades';
update public.categorias set imagen_url = '/fotos/ensaladas.webp' where nombre = 'Ensaladas';
update public.categorias set imagen_url = '/fotos/nigiris.webp' where nombre = 'Nigiris';
update public.categorias set imagen_url = '/fotos/ramen.webp' where nombre = 'Ramen y bowls';
update public.categorias set imagen_url = '/fotos/wok.webp' where nombre = 'Arroz wok';
update public.categorias set imagen_url = '/fotos/combos.webp' where nombre = 'Combos';
update public.categorias set imagen_url = '/fotos/infantil.webp' where nombre = 'Menú infantil';
update public.categorias set imagen_url = '/fotos/postres.webp' where nombre = 'Postres';
update public.categorias set imagen_url = '/fotos/bebidas.webp' where nombre = 'Sodas saborizadas';
update public.categorias set imagen_url = '/fotos/bebidas.webp' where nombre = 'Limonadas y jugos';
update public.categorias set imagen_url = '/fotos/bebidas.webp' where nombre = 'Otras bebidas';
update public.categorias set imagen_url = '/fotos/cervezas.webp' where nombre = 'Cervezas';
update public.categorias set imagen_url = '/fotos/margaritas.webp' where nombre = 'Margaritas';
update public.productos set imagen_url = '/fotos/cheese-kani.webp' where nombre = 'Ikigai cheese kani';
update public.productos set imagen_url = '/fotos/entradas.webp' where nombre = 'Camarones crispy';
update public.productos set imagen_url = '/fotos/festival.webp' where nombre = 'Kibou roll';
update public.productos set imagen_url = '/fotos/clasicos.webp' where nombre = 'California';
update public.productos set imagen_url = '/fotos/ensaladas.webp' where nombre = 'Ensalada tataki';
update public.productos set imagen_url = '/fotos/nigiris.webp' where nombre = 'Mix de nigiris x6';
update public.productos set imagen_url = '/fotos/ramen.webp' where nombre = 'Ramen de pollo crispy';
update public.productos set imagen_url = '/fotos/wok.webp' where nombre = 'Wok de mariscos';
update public.productos set imagen_url = '/fotos/postres.webp' where nombre = 'Choki cake';
update public.productos set imagen_url = '/fotos/cheesecake.webp' where nombre = 'Ikigai cheese cake';
update public.productos set imagen_url = '/fotos/margaritas.webp' where nombre = 'Margaritas 2x1';
update public.productos set imagen_url = '/fotos/cervezas.webp' where nombre = 'Cerveza Heineken';
update public.productos set imagen_url = '/fotos/salmon.webp' where nombre = 'Salmón parrilla';
update public.productos set imagen_url = '/fotos/combos.webp' where nombre = 'Combo Tomodashi';
